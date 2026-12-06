/** Keep the live protected groups restricted even after a rename. */
export function protectedGroupKind(group: { _id?: unknown; name?: string } | null | undefined): 'manager' | 'oa' | 'zy' | 'cw' | null {
    if (String(group?._id) === '69b7a53812fa86354712a286') return 'manager';
    if (String(group?._id) === '6ac6e45007d5233bbab86b16') return 'oa';
    if (String(group?._id) === '69ae8bb112fa863547111f38') return 'zy';
    if (String(group?._id) === '6b041742f315ae92cad2a247') return 'cw';
    const name = group?.name?.trim().toLowerCase();
    if (name === 'zy-group') return 'zy';
    return name === 'manager' || name === 'oa' || name === 'zy' || name === 'cw' ? name : null;
}

export function canAddGroupMember(role: string | null | undefined, group: { _id?: unknown; name?: string } | null | undefined): boolean {
    const kind = protectedGroupKind(group);
    if (kind === 'manager') return ['dev', 'manager', 'oa', 'it-hardware'].includes(role ?? '');
    if (kind === 'oa') return ['dev', 'oa'].includes(role ?? '');
    if (kind === 'zy' || kind === 'cw') return ['dev', 'oa', 'it-hardware'].includes(role ?? '');
    return true;
}
