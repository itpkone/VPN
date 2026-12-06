import { type Website } from "../types/types";

export const convertExcelTime = (value: any) => {
  if (typeof value === "number") {
    let totalMinutes = Math.round(value * 24 * 60);
    let hours = Math.floor(totalMinutes / 60);
    let minutes = totalMinutes % 60;
    return `${hours.toString().padStart(2, "0")}:${minutes
      .toString()
      .padStart(2, "0")}`;
  }
  return value;
};

export const mapWebsiteNamesToIds = (names: string, allWebsites: Website[]) => {
  if (!names) return [];

  return names
    .split(",")
    .map((name) => name.trim())
    .map((name) => {
      const site = allWebsites.find((w) => w.name === name);
      return site?._id;
    })
    .filter(Boolean);
};