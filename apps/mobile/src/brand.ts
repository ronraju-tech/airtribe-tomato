import Constants from 'expo-constants';
import type { Brand } from '../app.config';

export const brand = Constants.expoConfig!.extra!.brand as Brand;
