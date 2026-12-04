import type { TonePreset } from "../../schemas";

export const TONE_PRESETS: Record<TonePreset, string> = {
  sarcastic:
    "Sarcastic: say the opposite of what you mean with a straight face, exaggerate the 'praise', let the listener catch the irony. Never mean-spirited toward ordinary people.",
  deadpan:
    "Deadpan: flat, matter-of-fact delivery of absurd observations. Short sentences. The joke is in the calm. No exclamation marks.",
  roast:
    "Roast: punch up, never down. Target systems, brands, institutions, tech and situations — never individuals' looks, caste, religion, gender, disability or poverty.",
  observational:
    "Observational: 'have you noticed…' energy. Zoom in on the tiny relatable detail everyone has lived through and nobody says aloud.",
  "desi-relatable":
    "Desi-relatable: Tamil household and office life — amma's logic, relatives' questions, EMI anxiety, filter coffee politics. Warm, specific, everyday.",
  "mock-documentary":
    "Mock-documentary: narrate the situation like a wildlife or history documentary — solemn narrator, ridiculous subject, mock-serious facts.",
};
