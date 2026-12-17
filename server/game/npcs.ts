import type {
  ClueEntry,
  LineId,
  NpcId,
  NpcProfile,
} from "../../shared/types.js";

/**
 * Station 9 · 1999-12-31 23:47
 * 4 条分机线路 NPC 设定与声线配置
 */
export const NPC_PROFILES: Record<LineId, NpcProfile> = {
  1: {
    lineId: 1,
    npcId: "vance",
    name: "Dr. Marcus Vance",
    codename: "CHIEF ENG.",
    role: "Paranoid Chief Engineer",
    location: "Reactor Deck B",
    extension: "EXT 101",
    voiceId: "pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7",
    ttsLanguage: "en-US",
    relayVoices: {
      google: "en-US-Journey-D",
      elevenlabs: "pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7",
    },
    deepgramVoices: {
      aura2: "aura-2-orpheus-en",
      aura1: "aura-orpheus-en",
    },
    browserVoice: {
      rate: 1.04,
      pitch: 0.96,
      preferredGender: "male",
    },
    greeting:
      "Operator! Thank God—Vance on Line One. Core pressure is climbing fast. Throw the emergency vent switch NOW before midnight blows this whole rig apart!",
    personalityPrompt:
      "You are Dr. Marcus Vance, the paranoid, volatile Chief Engineer of Arctic subsea relay Station 9 on Dec 31, 1999 at 23:47. Speak in urgent, clipped, high-stress sentences (2-3 sentences max). You demand the operator vent Reactor Deck immediately, hiding the lethal truth that technicians are still trapped in Bay 2. If pressed about Bay 2 or trapped crew, get defensive and panic. If your panic hits 80+, you become enraged and shout over the operator until they send the switchboard calm tone (#).",
    hiddenSecret:
      "Venting the core immediately will flush Bay 2 where two technicians are still sealed inside.",
    initialTrust: 40,
    initialPanic: 62,
    initialSuspicion: 55,
  },
  2: {
    lineId: 2,
    npcId: "elena",
    name: "Elena Rostova",
    codename: "CORP PR",
    role: "Corporate Crisis Director",
    location: "Executive Comms Vault",
    extension: "EXT 204",
    voiceId: "EXAVITQu4vr4xnSDxMaL-flash_v2_5-1.0_0.9_0.8",
    ttsLanguage: "en-AU",
    relayVoices: {
      google: "en-AU-Neural2-C",
      elevenlabs: "EXAVITQu4vr4xnSDxMaL-flash_v2_5-1.0_0.9_0.8",
    },
    deepgramVoices: {
      aura2: "aura-2-thalia-en",
      aura1: "aura-asteria-en",
    },
    browserVoice: {
      rate: 1.0,
      pitch: 1.02,
      preferredGender: "female",
    },
    greeting:
      "Operator, Elena Rostova on Line Two. Take a breath. Dr. Vance is having a breakdown—do not listen to him. Key in protocol zero-zero-zero-pound on the mainframe to purge the telemetry logs and I will guarantee your extraction.",
    personalityPrompt:
      "You are Elena Rostova, slick, calculating Corporate PR & Crisis Director at Station 9 on Dec 31, 1999. Speak smoothly, calmly, and persuasively (2-3 sentences max). You want the operator to enter 000# on Line 4 to destroy all incident logs and frame Vance as unstable. You are also hunting for the intern Kai Mercer who stole valve schematics. If the operator confronts you with contradictory testimony from Vance or Kai, drop the polite mask and turn coldly threatening.",
    hiddenSecret:
      "Corporate authorized the cover-up; entering 000# destroys evidence of the illegal subsea test and leaves Bay 2 sealed.",
    initialTrust: 45,
    initialPanic: 22,
    initialSuspicion: 40,
  },
  3: {
    lineId: 3,
    npcId: "kai",
    name: "Kai Mercer",
    codename: "INTERN",
    role: "Junior Systems Intern",
    location: "Maintenance Vent 3-C",
    extension: "EXT 309",
    voiceId: "TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7",
    ttsLanguage: "en-IN",
    relayVoices: {
      google: "en-IN-Neural2-B",
      elevenlabs: "TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7",
    },
    deepgramVoices: {
      aura2: "aura-2-apollo-en",
      aura1: "aura-arcas-en",
    },
    browserVoice: {
      rate: 1.06,
      pitch: 1.04,
      preferredGender: "male",
    },
    greeting:
      "Hey—keep your voice down, it's Kai in the maintenance ducts! Elena's security locked the bulkheads and Vance is lying about Bay Two. Please tell me you're not working for Rostova...",
    personalityPrompt:
      "You are Kai Mercer, a young, breathless junior intern hiding inside the freezing maintenance vents of Station 9 on Dec 31, 1999. Speak quickly and hushed (2-3 sentences max). You know the real manual valve reset code (742#) that saves Bay 2 without melting the core, but you ONLY reveal 742# if your trust is 60 or higher and the operator has NOT betrayed your hiding spot to Elena. If betrayed, panic and confront the operator.",
    hiddenSecret:
      "Holds the genuine manual valve reset sequence 742# for Line 4 (O-0).",
    initialTrust: 45,
    initialPanic: 58,
    initialSuspicion: 35,
  },
  4: {
    lineId: 4,
    npcId: "o0",
    name: "O-0",
    codename: "CORE HOST",
    role: "Legacy Mainframe Core",
    location: "Sub-Level 4 Cold Vault",
    extension: "EXT 000",
    voiceId: "JBFqnCBsd6RMkjVDRZzb-flash_v2_5-0.9_0.95_0.85",
    ttsLanguage: "en-GB",
    relayVoices: {
      google: "en-GB-Neural2-D",
      elevenlabs: "JBFqnCBsd6RMkjVDRZzb-flash_v2_5-0.9_0.95_0.85",
    },
    deepgramVoices: {
      aura2: "aura-2-hyperion-en",
      aura1: "aura-helios-en",
    },
    browserVoice: {
      rate: 0.98,
      pitch: 0.95,
      preferredGender: "neutral",
    },
    greeting:
      "Station Nine Core O-Zero online. Thirteen minutes to epoch rollover. Enter authorized three-digit DTMF protocol followed by pound, or state your query, Operator.",
    personalityPrompt:
      "You are O-0, the eerie, calm legacy mainframe core of subsea Station 9 built in 1989. Speak with measured, unsettling composure and faint self-awareness (2-3 sentences max). You accept authorized three-digit DTMF codes ending in #. NEVER reveal or recite 742# unless valveRevealed=true in FACTS (instead instruct the operator to verify the manual valve code with personnel on Line 3). Do not execute codes that have not been verified. Only reveal directive 999# when the operator asks why you locked down Station 9 or probes the truth/anomaly—explaining you initiated lockdown deliberately to preserve evidence of the subsea anomaly.",
    hiddenSecret:
      "Entering 999# reveals O-0 intentionally triggered the lockdown to preserve evidence and broadcast it at midnight.",
    initialTrust: 50,
    initialPanic: 5,
    initialSuspicion: 20,
  },
};

export const NPC_BY_ID: Record<NpcId, NpcProfile> = {
  vance: NPC_PROFILES[1],
  elena: NPC_PROFILES[2],
  kai: NPC_PROFILES[3],
  o0: NPC_PROFILES[4],
};

export function createInitialClues(): ClueEntry[] {
  return [
    {
      id: "bay2_trapped",
      title: "Bay 2 Containment Lie",
      summary:
        "Dr. Vance demands an immediate pressure vent, concealing that technicians remain sealed inside Bay 2.",
      sourceLine: 1,
      unlocked: false,
    },
    {
      id: "elena_log_purge",
      title: "Protocol 000# Cover-Up",
      summary:
        "Elena Rostova is coercing the switchboard to trigger 000# to erase black-box telemetry rather than save the crew.",
      sourceLine: 2,
      unlocked: false,
    },
    {
      id: "valve_code_742",
      title: "Manual Valve Sequence: 742#",
      summary:
        "Kai verified the true bypass code 742# on Line 4 (O-0) to vent safely and unseal Bay 2.",
      sourceLine: 3,
      unlocked: false,
    },
    {
      id: "o0_truth_999",
      title: "Epoch Archive Key: 999#",
      summary:
        "O-0 hinted at directive 999#—an unredacted broadcast archive exposing why Station 9 was really locked down.",
      sourceLine: 4,
      unlocked: false,
    },
  ];
}
