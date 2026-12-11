export interface ModelPriceRate {
  input: number;      // USD per 1M input tokens
  output: number;     // USD per 1M output (+ thinking) tokens
  cacheRead: number;  // USD per 1M cached input tokens
  blended: number;    // Fallback blended USD per 1M total tokens (~85% input / 15% output)
}

export const VERTEX_PRICING: Record<string, ModelPriceRate> = {
  'gemini-4-neon': { input: 3.0, output: 15.0, cacheRead: 0.15, blended: 4.8 },
  'gemini-4-hydrogen': { input: 1.5, output: 7.5, cacheRead: 0.075, blended: 2.4 },
  'gemini-4-argon': { input: 0.5, output: 3.0, cacheRead: 0.05, blended: 0.88 },
  'gemini-4-carbon': { input: 6.0, output: 30.0, cacheRead: 0.3, blended: 9.6 },
  'gemini-3.1-pro-preview': { input: 2.0, output: 12.0, cacheRead: 0.2, blended: 3.5 },
  'gemini-3-flash-preview': { input: 0.5, output: 3.0, cacheRead: 0.05, blended: 0.88 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0, cacheRead: 0.31, blended: 2.56 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cacheRead: 0.075, blended: 0.63 },
};

export const BLENDED_PRICING_MAP: Record<string, number> = Object.fromEntries(
  Object.entries(VERTEX_PRICING).map(([model, rate]) => [model, rate.blended]),
);

export function getModelRate(model: string): ModelPriceRate {
  if (VERTEX_PRICING[model]) return VERTEX_PRICING[model];
  const lower = model.toLowerCase();
  if (lower.includes('carbon')) return VERTEX_PRICING['gemini-4-carbon'];
  if (lower.includes('neon')) return VERTEX_PRICING['gemini-4-neon'];
  if (lower.includes('hydrogen')) return VERTEX_PRICING['gemini-4-hydrogen'];
  if (lower.includes('argon')) return VERTEX_PRICING['gemini-4-argon'];
  if (lower.includes('3.1-pro')) return VERTEX_PRICING['gemini-3.1-pro-preview'];
  if (lower.includes('3-flash')) return VERTEX_PRICING['gemini-3-flash-preview'];
  if (lower.includes('flash')) return VERTEX_PRICING['gemini-2.5-flash'];
  return VERTEX_PRICING['gemini-4-neon'];
}

export function calculateDetailedCost(params: {
  model: string;
  promptTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  totalTokens: number;
}): number {
  const rate = getModelRate(params.model);
  const prompt = params.promptTokens ?? 0;
  const output = params.outputTokens ?? 0;
  const cached = Math.min(prompt, params.cachedTokens ?? 0);

  if (prompt > 0 || output > 0) {
    const uncachedInput = Math.max(0, prompt - cached);
    return (
      (uncachedInput * rate.input + cached * rate.cacheRead + output * rate.output) /
      1_000_000
    );
  }
  return (Math.max(0, params.totalTokens) * rate.blended) / 1_000_000;
}

export function estimateJobCostRange(params: {
  modelFast: string;
  modelPro: string;
  complexity?: 'low' | 'medium' | 'high';
}): { lowUsd: number; highUsd: number; note: string } {
  const fast = getModelRate(params.modelFast);
  const pro = getModelRate(params.modelPro);
  const complexity = params.complexity || 'medium';

  // Typical token footprint in millions across intake + design + spec + grill + build + review + approve:
  const scale =
    complexity === 'low'
      ? { fastM: [0.3, 0.7], proM: [0.8, 2.0] }
      : complexity === 'high'
        ? { fastM: [0.8, 1.8], proM: [3.5, 9.0] }
        : { fastM: [0.5, 1.2], proM: [1.8, 5.0] };

  const lowUsd = Number((scale.fastM[0] * fast.blended + scale.proM[0] * pro.blended).toFixed(2));
  const highUsd = Number((scale.fastM[1] * fast.blended + scale.proM[1] * pro.blended).toFixed(2));

  return {
    lowUsd,
    highUsd,
    note: `Estimated for ${complexity} complexity using ${params.modelFast} ($${fast.blended}/1M blended) and ${params.modelPro} ($${pro.blended}/1M blended).`,
  };
}
