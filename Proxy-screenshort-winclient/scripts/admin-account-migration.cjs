const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const roles = new Set(['dev', 'oa', 'manager', 'leader', 'trainer']);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const fields = ['username','name','password','role','websites','status','createdAt','updatedAt'];

function adminIdentity(user, ObjectId) {
    const id = createHash('sha256').update('okvpn-admin-v2:'+String(user._id)).digest('hex').slice(0,24);
    const result = { _id:new ObjectId(id), accountVersion:2, legacyUserId:user._id };
    for (const key of fields) if (user[key] !== undefined) result[key]=user[key];
    return result;
}

function planMigration(users, admins, ObjectId) {
    const canonical=admins.filter(a=>a.accountVersion===2), create=[],reuse=[],convert=[];
    assert.equal(new Set(canonical.map(a=>a.username)).size,canonical.length,'duplicate_canonical_username');
    const linked=canonical.filter(a=>a.legacyUserId);
    assert.equal(new Set(linked.map(a=>String(a.legacyUserId))).size,linked.length,'duplicate_canonical_legacy_id');
    for(const u of users) {
        if(u.role==='user')continue;
        assert(roles.has(u.role),'unsupported_backend_role');
        const desired=adminIdentity(u,ObjectId);
        const byName=canonical.find(a=>a.username===u.username);
        const byLink=canonical.find(a=>String(a.legacyUserId)===String(u._id));
        assert(!byName || String(byName.legacyUserId)===String(u._id),'canonical_username_conflict');
        if(byLink) {
            for(const k of ['username','name','password','role','websites'])assert(same(byLink[k],desired[k]),'canonical_admin_changed');
        } else {
            const historical=admins.filter(a=>a.accountVersion!==2 && a.username===u.username)
                .sort((a,b)=>Number(b.role===u.role)-Number(a.role===u.role)||String(a._id).localeCompare(String(b._id)));
            if(historical.length){
                desired._id=historical[0]._id;
                assert(!users.some(a=>String(a._id)===String(desired._id)),'admin_id_collision');
                reuse.push(desired);
            }else{
                assert(!admins.some(a=>String(a._id)===String(desired._id)) && !users.some(a=>String(a._id)===String(desired._id)),'admin_id_collision');
                create.push(desired);
            }
        }
        convert.push({userId:String(u._id),username:u.username,fromRole:u.role,adminId:String(byLink?byLink._id:desired._id)});
    }
    return {create,reuse,convert};
}
module.exports={planMigration};

// Read-only by default. Credentials remain in memory/private backups, never stdout.
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1});
async function main(){
    const fs=require('node:fs'),path=require('node:path');
    const args=process.argv.slice(2);const get=k=>args.find(a=>a.startsWith(k+'='))?.slice(k.length+1);
    const root=get('--app-root')||path.resolve(__dirname,'../BE_PROXY');
    const req=require('node:module').createRequire(path.join(root,'package.json'));
    req('dotenv').config({path:path.join(root,'.env'),quiet:true});
    const {MongoClient,ObjectId,BSON}=req('mongodb');
    const mode=args.includes('--prepare')?'prepare':args.includes('--convert')?'convert':'preview';
    assert(!(args.includes('--prepare')&&args.includes('--convert')),'choose_one_phase');
    const client=new MongoClient(process.env.MONGO_URL);await client.connect();const db=client.db();
    const startedAt=new Date();let locked=false;
    try{
        if(mode!=='preview'){
            assert(get('--backup-dir')&&path.isAbsolute(get('--backup-dir')),'absolute_backup_dir_required');
            if(mode==='convert'){
                const url=new URL(get('--ready-url')||'');
                assert(url.protocol==='https:' || (url.protocol==='http:' && ['127.0.0.1','localhost'].includes(url.hostname)),'invalid_ready_url');
                const response=await fetch(url,{signal:AbortSignal.timeout(5000)});const body=await response.json();
                assert(response.ok&&body.ready&&body.accountStorage==='separate-v2','separated_backend_not_ready');
            }
            await db.collection('OaSyncLock').updateOne({_id:'oa-checkin',busy:{$ne:true}},{$set:{busy:true,startedAt}},{upsert:true});locked=true;
        }
        const users=await db.collection('User').find().sort({_id:1}).toArray();
        const admins=await db.collection('AdminAccount').find().sort({_id:1}).toArray();
        const plan=planMigration(users,admins,ObjectId);
        const safe={mode,readAt:new Date(),vpnAccounts:users.length,legacyAdminRows:admins.filter(a=>a.accountVersion!==2).length,adminsToCopy:plan.create.length,adminsToReuse:plan.reuse.length,vpnRolesToConvert:plan.convert.length,accounts:plan.convert};
        if(mode==='preview'){console.log(JSON.stringify(safe));return;}
        const backup=path.join(get('--backup-dir'),'admin-split-'+Date.now());fs.mkdirSync(backup,{recursive:true,mode:0o700});
        fs.writeFileSync(path.join(backup,'before.bson'),BSON.serialize({users,admins}),{mode:0o600});
        fs.writeFileSync(path.join(backup,'plan.json'),JSON.stringify(safe,null,2),{mode:0o600});
        const collection=db.collection('AdminAccount');
        if(mode==='prepare'){
            await collection.createIndex({username:1},{unique:true,partialFilterExpression:{accountVersion:2},name:'canonical_admin_username'});
            await collection.createIndex({legacyUserId:1},{unique:true,partialFilterExpression:{accountVersion:2,legacyUserId:{$type:'objectId'}},name:'canonical_admin_legacy_id'});
            for(const a of [...plan.create,...plan.reuse]){
                const current=await db.collection('User').findOne({_id:a.legacyUserId});
                const original=users.find(u=>String(u._id)===String(a.legacyUserId));
                for(const k of fields)assert(same(current?.[k],original[k]),'source_changed_before_copy');
                const previous=admins.find(old=>String(old._id)===String(a._id));
                if(previous){
                    const {_id,...values}=a;
                    const result=await collection.updateOne(previous,{$set:values},{upsert:false});
                    assert.equal(result.matchedCount,1,'historical_admin_changed_before_reuse');
                }else await collection.insertOne(a);
            }
        }else{
            assert.equal(plan.create.length+plan.reuse.length,0,'prepare_administrators_first');
            for(const change of plan.convert){
                const old=users.find(u=>String(u._id)===change.userId);
                const result=await db.collection('User').updateOne(old,{$set:{role:'user'}},{upsert:false});
                assert.equal(result.matchedCount,1,'vpn_changed_before_conversion');
                fs.appendFileSync(path.join(backup,'converted.jsonl'),JSON.stringify(change)+'\n',{mode:0o600});
            }
        }
        const after=await db.collection('User').find().sort({_id:1}).toArray();
        const digest=rows=>createHash('sha256').update(Buffer.concat(rows.map(({role,...rest})=>BSON.serialize(rest)))).digest('hex');
        assert.equal(digest(users),digest(after),'runtime_changed_during_migration');
        const adminsAfter=await collection.find().sort({_id:1}).toArray();
        const remaining=planMigration(after,adminsAfter,ObjectId);
        assert.equal(remaining.create.length+remaining.reuse.length,0,'admin_copy_incomplete');
        if(mode==='convert')assert.equal(remaining.convert.length,0,'conversion_incomplete');
        for(const a of admins){if(plan.reuse.some(x=>String(x._id)===String(a._id)))continue;assert.equal(BSON.serialize(a).toString('hex'),BSON.serialize(adminsAfter.find(x=>String(x._id)===String(a._id))).toString('hex'),'unrelated_admin_changed');}
        const result={...safe,backup,runtimeUnchanged:true,unrelatedAdminsUnchanged:true,remainingConversions:remaining.convert.length};
        fs.writeFileSync(path.join(backup,'result.json'),JSON.stringify(result,null,2),{mode:0o600});console.log(JSON.stringify(result));
    }finally{
        if(locked)await db.collection('OaSyncLock').updateOne({_id:'oa-checkin',busy:true,startedAt},{$set:{busy:false}});
        await client.close();
    }
}
