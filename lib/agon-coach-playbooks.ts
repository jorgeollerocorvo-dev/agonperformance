/**
 * AGON AI Head Coach — Sport Playbooks.
 *
 * The "science as reviewable data" layer. Each playbook encodes, as plain
 * editable data (NOT hidden inside a model prompt), the evidence-based
 * principles the Head Coach must apply for a given sport/goal:
 *   - periodization model
 *   - progressive-overload rule
 *   - recovery / deload management
 *   - assessment focus (which athlete data matters most)
 *   - evidence notes (the principle being applied — auditable by a human coach)
 *   - safety notes
 *   - generation directives injected into the shared program generator
 *
 * This is intentionally data, so Jorge can read, correct and extend the
 * coaching science without touching generation code. Nothing here calls a
 * model or the database.
 *
 * NOTE: motorsport / F1 playbooks cover PHYSICAL PREPARATION ONLY (strength,
 * neck/core, heat-tolerant conditioning, grip, reaction under load). They are
 * not driving, medical or race-craft advice.
 */

export type PlaybookCategory =
  | "strength"
  | "physique"
  | "mixed"
  | "endurance"
  | "weightlifting"
  | "motorsport"
  | "general";

export type Playbook = {
  id: string;
  label: string;
  category: PlaybookCategory;
  /** One-line description shown in the console. */
  summary: string;
  /** Sensible defaults the console pre-fills (coach can override). */
  defaults: {
    weeks: number;
    daysPerWeek: number;
    style: string; // maps to ProgramBrief.style
    equipment: string | null;
  };
  /** Which athlete data the Head Coach should weigh most for this sport. */
  assessmentFocus: string[];
  /** Periodization model applied across the mesocycle. */
  periodization: string;
  /** Progressive-overload rule (how load/volume advances week to week). */
  progression: string;
  /** Recovery / deload / autoregulation guidance. */
  recovery: string;
  /** Evidence notes — the principle being applied, auditable by a human. */
  evidence: string[];
  /** Safety constraints the generator must respect. */
  safety: string[];
  /**
   * Sport-specific coaching directives injected into the generator's `needs`.
   * Written as instructions to an elite S&C coach.
   */
  directives: string;
};

export const PLAYBOOKS: Playbook[] = [
  {
    id: "strength",
    label: "Maximal Strength",
    category: "strength",
    summary: "Barbell strength — squat, bench, deadlift, press. Low reps, high intent.",
    defaults: { weeks: 6, daysPerWeek: 4, style: "strength", equipment: null },
    assessmentFocus: ["current 1RMs", "training age", "injury history", "available equipment"],
    periodization: "Linear-to-block mesocycle: accumulation (volume) → intensification (load) → realization/test. For ≥6 weeks, 2-week waves with a deload every 3rd–4th week.",
    progression: "Primary lifts advance ~2.5–5% load/week while reps hold, OR add 1 set at the same %1RM. Prefer %1RM or RPE 7–9 over absolute kilos. Back off ~10% on deload weeks.",
    recovery: "48–72 h between heavy sessions for the same primary lift. One deload per block (≈60% volume). Autoregulate: if check-in energy/sleep is low or last-session RPE was maxed, hold load instead of progressing.",
    evidence: [
      "Specificity & progressive overload — strength adapts to heavy, low-rep practice of the trained lifts.",
      "Intensity ~80–95% 1RM, 1–5 reps, 3–6 sets for maximal strength (ACSM/NSCA consensus ranges).",
      "Fatigue management via deloads sustains long-term progression (fitness–fatigue model).",
    ],
    safety: ["No week-1 maximal testing.", "Respect injury history — swap contraindicated loaded patterns for tolerable variants."],
    directives:
      "Program maximal-strength work: main barbell lift at 80–92% 1RM (1–5 reps, 3–6 sets, long rest 3–5 min), one secondary strength lift, then targeted accessories for weak points and prehab. Schedule any max test only in the final week.",
  },
  {
    id: "hypertrophy",
    label: "Hypertrophy (Muscle Gain)",
    category: "physique",
    summary: "Muscle growth — moderate loads, controlled volume, body-part focus.",
    defaults: { weeks: 8, daysPerWeek: 5, style: "bodybuilding", equipment: null },
    assessmentFocus: ["priority muscle groups", "training age", "weekly set tolerance", "equipment"],
    periodization: "Volume-progression mesocycle: start near MEV (minimum effective volume) and add sets weekly toward MRV (maximum recoverable volume), then deload and reset.",
    progression: "Hold load, add reps within 6–15 range; once top of range reached, add load and drop back to bottom (double progression). Add ~1–2 sets/muscle/week across the block. Most sets 1–3 reps shy of failure.",
    recovery: "Each muscle trained ~2×/week. Deload (≈half volume) after 4–6 accumulating weeks or when joint aches / performance drop appear.",
    evidence: [
      "Hypertrophy scales with weekly hard sets per muscle (dose–response up to a recoverable ceiling).",
      "Effective rep ranges ~6–20 taken near failure; proximity to failure matters more than exact load.",
      "~1.6–2.2 g/kg/day protein supports growth (nutrition noted for the coach, not programmed here).",
    ],
    safety: ["Keep 1–3 reps in reserve on most sets to manage joint/tendon load.", "Balance push/pull volume to protect shoulders."],
    directives:
      "Program a hypertrophy split appropriate to the day count (upper/lower or push/pull/legs). 10–20 hard sets/muscle/week, reps 6–15, 1–3 RIR, rest 60–120 s. Bias volume toward the athlete's priority muscle groups.",
  },
  {
    id: "fat-loss",
    label: "Fat Loss / Recomposition",
    category: "physique",
    summary: "Preserve muscle in a deficit — resistance base + conditioning.",
    defaults: { weeks: 8, daysPerWeek: 4, style: "bodybuilding", equipment: null },
    assessmentFocus: ["current training load", "recovery capacity in a deficit", "injury history", "cardio preference"],
    periodization: "Maintenance-biased strength block with progressive conditioning. Volume is held (not pushed to MRV) because recovery is impaired in an energy deficit; conditioning increases gradually.",
    progression: "Keep resistance LOAD/intensity to preserve muscle; do NOT chase big strength PRs in a deficit. Progress conditioning: add ~5–10%/week to steps/zone-2 minutes or intervals. Strength sets 4–8 reps, maintain weights.",
    recovery: "Expect blunted recovery; cap hard conditioning to 2–3×/week, keep ≥1 full rest day, add zone-2 low-impact work. Watch check-in energy/sleep and reduce volume if trending down.",
    evidence: [
      "In a deficit, resistance training + adequate protein preserves lean mass; emphasis on intensity-maintenance.",
      "Fat loss is driven by the energy deficit; training protects muscle and raises activity expenditure.",
      "Mixed resistance + low-intensity cardio (zone 2) balances adherence and recovery.",
    ],
    safety: ["Do not program aggressive volume jumps in a deficit.", "Flag that nutrition (deficit, protein) is set with the coach — not prescribed here."],
    directives:
      "Program a strength-maintenance base (compound lifts, 4–8 reps, hold loads) plus progressive conditioning (zone-2 + 1–2 interval sessions/week). Keep total hard volume moderate; prioritize adherence and muscle retention over PRs.",
  },
  {
    id: "crossfit",
    label: "CrossFit",
    category: "mixed",
    summary: "Constantly varied — strength + gymnastics skill + metcon conditioning.",
    defaults: { weeks: 6, daysPerWeek: 5, style: "crossfit", equipment: null },
    assessmentFocus: ["benchmark WOD times", "gymnastics skills", "Olympic-lift technique", "engine (aerobic) vs strength gaps", "priority gaps"],
    periodization: "Concurrent/undulating: rotate strength, gymnastics skill, and energy-system work daily. Mesocycle builds work capacity, then sharpens with benchmark re-tests. Deload every 3rd–4th week.",
    progression: "Strength pieces: %1RM waves as in the strength playbook. Conditioning: progress by density (more work / same time) or shorter rest. Gymnastics: progress skill complexity and unbroken volume.",
    recovery: "Manage concurrent fatigue — avoid heavy lower-body strength the day before a high-leg-demand metcon. Deload includes lighter loads and shorter metcons. Autoregulate off daily readiness.",
    evidence: [
      "Concurrent training develops strength + aerobic capacity; sequence to limit interference (strength before long conditioning).",
      "Benchmark WODs (Girls/Heroes) provide repeatable performance tests.",
      "Skill acquisition needs frequent, lower-fatigue practice separate from max efforts.",
    ],
    safety: ["Scale gymnastics volume to protect shoulders/wrists.", "Don't stack maximal Olympic lifts into a fatigued metcon."],
    directives:
      "Each training day: warm-up, a strength or Olympic-lift piece, a gymnastics skill or accessory, and a conditioning piece (AMRAP/EMOM/for-time) with clear stimulus and target. Rotate modalities and time domains across the week. Re-test one benchmark in the final week.",
  },
  {
    id: "hyrox",
    label: "HYROX",
    category: "endurance",
    summary: "Run + functional stations — compromised running under fatigue.",
    defaults: { weeks: 8, daysPerWeek: 5, style: "hybrid", equipment: null },
    assessmentFocus: ["5–10k run pace", "running volume tolerance", "station weaknesses (sled, wall balls, lunges)", "compromised-running ability"],
    periodization: "Hybrid base → build → peak. Build aerobic base + strength-endurance, then specific 'compromised running' (run intervals paired with stations), taper into race week.",
    progression: "Running: progress weekly volume ≤10%/week; add tempo/threshold work. Stations: progress load/reps toward race standards. Add run-station transitions (brick sessions) in the build phase.",
    recovery: "Separate hard run days from heavy strength-endurance; 1–2 easy aerobic days. Taper race volume ~40–50% in the final week while keeping intensity.",
    evidence: [
      "HYROX performance is limited by running economy under fatigue — train 'compromised running' specifically.",
      "≤10%/week running volume progression limits overuse injury risk.",
      "Strength-endurance (sled, lunges, wall balls) transfers when trained at race-specific loads/reps.",
    ],
    safety: ["Cap running volume jumps (≤10%/week).", "Monitor Achilles/knee load from sled and lunge volume."],
    directives:
      "Program hybrid days: structured running (easy/tempo/intervals), functional strength-endurance matching the 8 HYROX stations, and brick sessions pairing runs with stations under fatigue. Progress running volume conservatively; taper the final week.",
  },
  {
    id: "running",
    label: "Running (5k–Marathon)",
    category: "endurance",
    summary: "Endurance running — polarized base, threshold, race-specific peak.",
    defaults: { weeks: 10, daysPerWeek: 5, style: "hybrid", equipment: "running + optional gym for strength" },
    assessmentFocus: ["target race distance", "current weekly mileage", "recent race/time-trial pace", "injury history (shins/knees/Achilles)"],
    periodization: "Base → build → peak → taper. Polarized distribution: ~80% easy aerobic, ~20% hard (threshold/VO2). Long run progresses through the build; taper 2–3 weeks out.",
    progression: "Weekly mileage up ≤10%/week with a down-week every 3rd–4th week. Introduce threshold then VO2 intervals as the base matures. Long run grows toward race-specific duration.",
    recovery: "Hard/easy alternation; most days truly easy (conversational). Down weeks cut volume ~20–30%. 1–2 strength sessions/week for durability (not fatigue).",
    evidence: [
      "Polarized/80-20 intensity distribution is well-supported for endurance development.",
      "≤10%/week mileage progression + down weeks reduce overuse injury.",
      "Heavy, low-rep strength improves running economy without added bulk.",
    ],
    safety: ["Never jump mileage >10%/week.", "Keep easy days easy — intensity creep causes injury and stagnation."],
    directives:
      "Program a running week: majority easy aerobic runs, one threshold/tempo and (in build) one VO2 interval session, a progressing long run, plus 1–2 short heavy-strength sessions for economy and durability. Include a taper if the block ends at a race.",
  },
  {
    id: "olympic-weightlifting",
    label: "Olympic Weightlifting",
    category: "weightlifting",
    summary: "Snatch & clean-and-jerk — technique, positions, strength.",
    defaults: { weeks: 6, daysPerWeek: 4, style: "weightlifting", equipment: "barbell, platform, bumpers, squat rack" },
    assessmentFocus: ["snatch & C&J 1RMs", "back/front squat 1RMs", "technical proficiency", "mobility (overhead, ankles)", "injury history"],
    periodization: "Classic weightlifting waves: technique/volume → intensity → competition/peak. Daily undulation of the competition lifts + squat strength; deload before testing.",
    progression: "Competition lifts by %1RM waves (70–90%+), prioritizing bar speed and positions over grinding. Squats progress on their own strength curve. Add complexity/intent as technique holds.",
    recovery: "High CNS demand — manage with lighter technique days and planned deloads. Autoregulate: back off % if bar speed/positions degrade or readiness is low.",
    evidence: [
      "Specificity: the classic lifts and their derivatives drive weightlifting performance.",
      "Velocity/position quality at submaximal loads builds technique more than grinding maximal singles.",
      "Squat strength underpins the clean & jerk; programmed on a parallel strength track.",
    ],
    safety: ["Technique before load — do not add % if positions break down.", "Respect overhead/ankle mobility limits; regress to tolerable variants."],
    directives:
      "Program weightlifting days: snatch and clean-and-jerk (or their derivatives/complexes) at prescribed %1RM emphasizing positions and bar speed, a squat strength lift, and targeted pulls/accessories. Avoid week-1 maxing; test in the final week only.",
  },
  {
    id: "motorcycle-racing",
    label: "Motorcycle Racing (physical prep)",
    category: "motorsport",
    summary: "Rider conditioning — neck/core, grip, heat-tolerant cardio. Physical prep only.",
    defaults: { weeks: 8, daysPerWeek: 4, style: "hybrid", equipment: null },
    assessmentFocus: ["neck & grip endurance", "aerobic capacity", "heat tolerance", "core/anti-rotation strength", "injury history"],
    periodization: "General prep → specific prep → in-season maintenance. Build a strength + aerobic base, then bias to sport-specific endurance (neck, forearm/grip, core) and heat-tolerant conditioning; maintain through the race calendar.",
    progression: "Strength advances per the strength playbook (sub-maximal, injury-safe). Grip/neck endurance progresses by time-under-tension and reps. Conditioning progresses interval density to mimic race-pace heart rates.",
    recovery: "Fit sessions around track time and travel; prioritize neck/forearm recovery. Reduce volume on race weeks to maintenance; keep CNS fresh.",
    evidence: [
      "Road racing imposes high sustained heart rates, grip and neck loading, and heat stress — train these capacities specifically.",
      "Neck and core anti-rotation strength improve control and reduce fatigue-driven error.",
      "Heat-tolerant aerobic conditioning supports performance in hot leathers.",
    ],
    safety: [
      "PHYSICAL PREPARATION ONLY — not riding technique, medical or race-craft advice.",
      "Keep strength sub-maximal and injury-safe; a hurt rider can't ride.",
      "Progress neck work gradually to avoid cervical strain.",
    ],
    directives:
      "Program rider physical prep: full-body sub-maximal strength (emphasis on core/anti-rotation, posterior chain, grip/forearm endurance), progressive neck conditioning, and heat-tolerant interval cardio at race-like heart rates. Keep loads safe; bias to maintenance on race weeks. Do NOT give riding or racing instruction.",
  },
  {
    id: "formula-1",
    label: "Formula 1 / Motorsport (physical prep)",
    category: "motorsport",
    summary: "Driver conditioning — neck under g-load, core, grip, heat, cognition under load.",
    defaults: { weeks: 8, daysPerWeek: 5, style: "hybrid", equipment: null },
    assessmentFocus: ["neck strength/endurance (lateral)", "aerobic + heat tolerance", "grip & forearm endurance", "core stability", "reaction under physical load"],
    periodization: "Off-season base (strength + aerobic) → specific prep (neck under sustained load, heat, cognitive-under-load) → in-season maintenance across race weeks.",
    progression: "Strength sub-maximal and injury-safe. Neck: progress isometric hold time and banded lateral load. Conditioning: raise interval density toward sustained high heart rates in heat. Add simple cognitive-under-load drills during conditioning.",
    recovery: "Dense race calendar — maintenance volume on race weeks, deload between triple-headers. Protect the neck and CNS; prioritize sleep/heat recovery (noted for the coach).",
    evidence: [
      "F1 drivers sustain high heart rates (~150–170 bpm for ~1.5–2 h), repeated lateral neck g-loads, grip and core loading, and cabin heat — all trainable physical capacities.",
      "Lateral neck strength/endurance is the signature demand (sustained g through corners).",
      "Heat-tolerant aerobic fitness and core stability underpin consistency and late-race focus.",
    ],
    safety: [
      "PHYSICAL PREPARATION ONLY — not driving technique, medical or race-engineering advice.",
      "Neck/g-load work must progress gradually and sub-maximally.",
      "Keep strength injury-safe; the goal is durability and endurance, not maximal lifts.",
    ],
    directives:
      "Program driver physical prep: sub-maximal full-body strength (core stability, posterior chain, grip/forearm endurance), progressive lateral neck strength/endurance (isometrics + banded, sub-maximal), heat-tolerant interval conditioning at sustained high heart rates, and optional simple reaction/cognitive-under-load drills during conditioning. Maintenance on race weeks. Do NOT give driving or racing instruction.",
  },
  {
    id: "general",
    label: "General / Hybrid",
    category: "general",
    summary: "Balanced fitness — strength, conditioning and health for any goal.",
    defaults: { weeks: 6, daysPerWeek: 4, style: "hybrid", equipment: null },
    assessmentFocus: ["standing goals", "training frequency", "injury history", "equipment"],
    periodization: "Simple undulating block: alternate strength-biased and conditioning-biased days; build volume for 3 weeks, deload on the 4th.",
    progression: "Compound lifts progress by small weekly load or added sets (RPE 7–8). Conditioning progresses by time/density. Double progression on accessories.",
    recovery: "At least one full rest day; keep 1–2 reps in reserve; deload every 4th week. Autoregulate off weekly check-ins.",
    evidence: [
      "Progressive overload + adequate recovery drives adaptation across any general-fitness goal.",
      "Mixing resistance and aerobic work supports health and body composition.",
      "Moderate, sustainable volume beats sporadic maximal efforts for long-term adherence.",
    ],
    safety: ["Keep intensity autoregulated; prioritize technique and consistency."],
    directives:
      "Program balanced days: warm-up, a main strength lift, supporting accessories, and a conditioning finisher. Alternate upper/lower and strength/conditioning emphasis across the week. Progress conservatively and include a rest day.",
  },
];

export function getPlaybook(id: string): Playbook | undefined {
  return PLAYBOOKS.find((p) => p.id === id);
}

export function playbookChoices(): Array<{ id: string; label: string; summary: string }> {
  return PLAYBOOKS.map((p) => ({ id: p.id, label: p.label, summary: p.summary }));
}

/**
 * Compose the evidence-based coaching directive block that the Head Coach
 * injects into the generator's `needs` field. Kept here (not in the prompt)
 * so the applied science is explicit and reviewable.
 */
export function playbookBrief(p: Playbook, extras?: { readinessNote?: string | null }): string {
  const lines = [
    `SPORT/GOAL: ${p.label}.`,
    `Coaching directives: ${p.directives}`,
    `Periodization: ${p.periodization}`,
    `Progressive overload: ${p.progression}`,
    `Recovery management: ${p.recovery}`,
    `Apply these evidence-based principles: ${p.evidence.join(" ")}`,
    `Safety: ${p.safety.join(" ")}`,
  ];
  if (extras?.readinessNote) lines.push(`Athlete readiness right now: ${extras.readinessNote} Adjust early-week intensity accordingly.`);
  return lines.join("\n");
}
