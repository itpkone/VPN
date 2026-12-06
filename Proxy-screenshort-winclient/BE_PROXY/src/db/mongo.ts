import mongoose from 'mongoose';
import { env } from '../env';
import { rolloutOptions } from '../utils/safeRollout';
export async function connectMongo() {
  const uri = env.MONGO_URL;

  try {
    await mongoose.connect(uri, rolloutOptions().mongo);
    console.log('Mongo connected');
  } catch (err) {
    console.error('Mongo connection error:', err);
    throw err;
  }
}
