import { Schema, model } from 'mongoose'

export interface IBlockedDomain {
    site: string
}

const BlockedDomainSchema = new Schema<IBlockedDomain>(
    {
        site: {
            type: String,
            required: true,
            match: /^domain:/
        }
    },
    { timestamps: true }
)

export const BlockedDomainModel = model<IBlockedDomain>(
    'BlockedDomain',
    BlockedDomainSchema,
    'BlockedDomain'
)
