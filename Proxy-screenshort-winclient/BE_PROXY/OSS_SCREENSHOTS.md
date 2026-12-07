# Alibaba OSS screenshot bucket

Create a dedicated bucket in **Singapore (ap-southeast-1)**. Select **Standard**
storage, **LRS**, **Private** ACL, and **Block Public Access**. Use server-side
encryption with OSS-managed keys. The dashboard loads images through signed HTTPS
URLs, so a public bucket, website hosting, and dashboard CORS rules are unnecessary.

Create a lifecycle rule to expire objects under `screens/` after **45 days**.
MongoDB expires screenshot metadata separately. The bucket rule also handles
objects left behind if MongoDB expires their metadata before the cleanup job runs.

Use a RAM identity scoped to the screenshot bucket's `screens/*` objects.
Grant `oss:PutObject`, `oss:GetObject`, and `oss:DeleteObject` on
`acs:oss:*:*:<bucket-name>/screens/*`. Configure the backend environment:

```dotenv
SCREENSHOT_BUCKET_PROVIDER=oss
OSS_REGION=oss-ap-southeast-1
OSS_BUCKET=your-bucket-name
OSS_ACCESS_KEY_ID=
OSS_ACCESS_KEY_SECRET=
```

The default Singapore public endpoint lets the Unihost backend reach OSS.
Keep credentials in the backend environment. Only the authorized screenshot
listing routes generate signed links. Links expire after 15 minutes. Reopen or
refresh the screenshot listing to obtain new links.

`SCREENSHOT_BUCKET_PROVIDER` selects the destination for new screenshots.
It defaults to `oss`. Set it to `r2` to write to Cloudflare R2 using
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY`, `R2_SECRET_KEY`, `R2_BUCKET`, and the existing
public HTTPS media URL in `R2_PUBLIC`. R2 writes use the existing public URL
delivery model. OSS writes use private objects and signed links.

Keep both providers' settings available while screenshots exist in both
buckets. Existing records retain their original storage location. Switching the
destination does not move files. Set a matching retention rule on the legacy
bucket if needed because its MongoDB metadata can expire independently.
Remove legacy R2 access only after old screenshots have expired or been migrated.
The MongoDB backup script has separate settings and is outside this change.

On a staging deployment, upload a capture from a Windows client and open it in
the admin gallery. If the OA integration is enabled, check that it can consume
the returned signed image URLs as well.
