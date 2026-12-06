import mongoose from 'mongoose';
import { TrafficModel } from './schemas/traffic.schema';

function randomFluctuation(base: number, percent: number = 10): number {
    const delta = base * (percent / 100);
    return Math.floor(base + (Math.random() * 2 - 1) * delta);
}

export async function insertSample() {

    const baseBytesReceived = 137337;
    const baseBytesSent = 320748;

    const data = [
        { timestamp: new Date("2025-11-13T17:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T18:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T19:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T20:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T21:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T22:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-13T23:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T00:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T01:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T02:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T03:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T04:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T05:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
        { timestamp: new Date("2025-11-14T06:00:00Z"), bytesReceived: randomFluctuation(baseBytesReceived), bytesSent: randomFluctuation(baseBytesSent) },
    ];


    await TrafficModel.insertMany(data);

    console.log('Inserted sample traffic records as UTC Date objects.');
}
