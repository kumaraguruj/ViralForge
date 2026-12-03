export type ScoringWeights = {
  velocity: number;
  engagement: number;
  /** Added per additional independent source covering the same story. */
  crossSourceBoost: number;
  halfLifeHours: number;
};

export const DEFAULT_WEIGHTS: ScoringWeights = { velocity: 1, engagement: 1, crossSourceBoost: 0.5, halfLifeHours: 12 };
