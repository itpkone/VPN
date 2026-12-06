import { WebsiteModel, WebsiteDocument } from '../models/website.model';
import { WebsiteRepository } from '../repositories/website.repository';
import { CreateWebsiteInput, UpdateWebsiteInput } from '../contracts/website.contracts';

export class WebsiteService {
    constructor(private websiteRepo: WebsiteRepository) { }

    async createWebsite(data: CreateWebsiteInput): Promise<WebsiteDocument> {
        const website = new WebsiteModel({
            name: data.name,
        });

        return website.save();
    }

    async updateWebsite(id: string, data: UpdateWebsiteInput): Promise<WebsiteDocument | null> {
        const website = await this.websiteRepo.findById(id);
        if (!website) {
            return null;
        }

        if (data.name !== undefined) {
            website.name = data.name;
        }

        return website.save();
    }

    async deleteWebsite(id: string): Promise<void> {
        await WebsiteModel.findByIdAndDelete(id).exec();
    }
}
