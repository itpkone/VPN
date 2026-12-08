import type { Website } from "../types/types";

export function pkoneWebsiteOptions(websites: Website[]): Website[] {
  return websites.filter(website => website.name.trim().toUpperCase() === "PKONE");
}
