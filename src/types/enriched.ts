import type { Kursplan } from './app';

export type EnrichedKursplan = Kursplan & {
  trainerName: string;
};
