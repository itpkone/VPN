import { WebsiteModel, WebsiteDocument } from '../models/website.model';

export class WebsiteRepository {
    findAll(scopeIds?: string[]): Promise<WebsiteDocument[]> {
        // Scoped admin: only the websites bound to them. Full access → all.
        const query = scopeIds !== undefined
            ? { _id: { $in: scopeIds } }
            : {};
        return WebsiteModel.find(query).select('_id name').exec();
    }

    findById(id: string): Promise<WebsiteDocument | null> {
        return WebsiteModel.findById(id).exec();
    }
}
