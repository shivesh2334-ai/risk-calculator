'use strict';

const { PREVENT_COEFFS } = require('../public/js/prevent-coeffs.js');
const RiskEngines = require('../public/js/risk-engines.js');

const HOSTED_MODELS = {
  claude: {
    label: 'Claude',
    keyEnv: 'ANTHROPIC_API_KEY',
    modelEnv: 'ANTHROPIC_MODEL',
    defaultModel: 'claude-sonnet-4-6',
    url: 'https://api.anthropic.com/v1/messages',
  },
  grok: {
    label: 'Grok',
    keyEnv: 'XAI_API_KEY',
    modelEnv: 'XAI_MODEL',
    defaultModel: 'grok-4-1-fast-non-reasoning',
    url: 'https://api.x.ai/v1/chat/completions',
  },
};

const GEMINI_MODELS = {
  'gemini-4-neon': {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon (Clinical Reasoning)',
    shortLabel: 'Gemini 4 Neon',
  },
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Free-Tier Eligible)',
    shortLabel: 'Gemini 4 Hydrogen',
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Free-Tier Eligible)',
    shortLabel: 'Gemini 3.1 Flash Lite',
  },
};

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const ETHNICITY_LABELS = {
  1: 'White or not stated',
  2: 'Indian',
  3: 'Pakistani',
  4: 'Bangladeshi',
  5: 'Other Asian',
  6: 'Black Caribbean',
  7: 'Black African',
  8: 'Chinese',
  9: 'Other ethnic group',
};

const SMOKE_LABELS = {
  1: 'Non-smoker',
  2: 'Ex-smoker',
  3: 'Light smoker (<10 cig/day)',
  4: 'Moderate smoker (10–19 cig/day)',
  5: 'Heavy smoker (>=20 cig/day)',
};

function finiteOrNull(val, min, max) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

function triBoolOrNull(val) {
  if (val === true || val === 'yes') return true;
  if (val === false || val === 'no') return false;
  return null;
}

function enumOrDefault(val, allowed, fallback) {
  return allowed.includes(val) ? val : fallback;
}

/**
 * Strictly sanitize all client-submitted clinical fields so only bounded numbers,
 * booleans, and allowlisted clinical enums are evaluated and sent to the LLM.
 */
function sanitizeClinicalInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Object.assign(new Error('Invalid clinical profile payload.'), { statusCode: 400 });
  }

  return {
    // Shared Core
    age: finiteOrNull(raw.age, 18, 100),
    sex: enumOrDefault(raw.sex, ['male', 'female'], null),
    ethnicity: finiteOrNull(raw.ethnicity, 1, 9) ?? 2,
    pceRace: enumOrDefault(raw.pceRace, ['auto', 'white', 'aa'], 'auto'),
    heightCm: finiteOrNull(raw.heightCm, 100, 240),
    weightKg: finiteOrNull(raw.weightKg, 25, 250),
    bmiDirect: finiteOrNull(raw.bmiDirect, 12, 70),
    sbp: finiteOrNull(raw.sbp, 60, 300),
    dbp: finiteOrNull(raw.dbp, 30, 200),
    bpTx: triBoolOrNull(raw.bpTx),
    statin: triBoolOrNull(raw.statin),
    tc: finiteOrNull(raw.tc, 40, 1500),
    hdl: finiteOrNull(raw.hdl, 5, 250),
    ldl: finiteOrNull(raw.ldl, 0, 1200),
    smokeCat: finiteOrNull(raw.smokeCat, 1, 5),
    smokelessTobacco: triBoolOrNull(raw.smokelessTobacco),
    heavySmokingOver1Pack: triBoolOrNull(raw.heavySmokingOver1Pack),
    dmStatus: enumOrDefault(raw.dmStatus, ['none', 't1', 't2'], null),
    dmTod: triBoolOrNull(raw.dmTod),
    ckdStage: enumOrDefault(raw.ckdStage, ['none', '3a', '3b', '4', '5'], 'none'),
    ascvd: triBoolOrNull(raw.ascvd),

    // ASCVD / PREVENT specific
    egfr: finiteOrNull(raw.egfr, 5, 180),
    hba1c: finiteOrNull(raw.hba1c, 3, 20),
    uacr: finiteOrNull(raw.uacr, 0.01, 30000),
    sdi: finiteOrNull(raw.sdi, 1, 10),

    // QRISK3 specific
    sbpSd: finiteOrNull(raw.sbpSd, 0, 80),
    townsend: finiteOrNull(raw.townsend, -10, 15),
    qrFhCvd: Boolean(raw.qrFhCvd),
    qrAF: Boolean(raw.qrAF),
    qrMigraine: Boolean(raw.qrMigraine),
    qrRA: Boolean(raw.qrRA),
    qrSLE: Boolean(raw.qrSLE),
    qrSMI: Boolean(raw.qrSMI),
    qrAtypicalAntipsy: Boolean(raw.qrAtypicalAntipsy),
    qrSteroids: Boolean(raw.qrSteroids),
    qrED: Boolean(raw.qrED),
    qrLifetime: finiteOrNull(raw.qrLifetime, 0, 100),
    qrEndAge: finiteOrNull(raw.qrEndAge, 26, 105),

    // LAI 2023 specific
    plaque: triBoolOrNull(raw.plaque),
    fh: enumOrDefault(raw.fh, ['unknown', 'no', 'het', 'hom'], 'unknown'),
    recurrent: triBoolOrNull(raw.recurrent),
    catC: triBoolOrNull(raw.catC),
    cac: finiteOrNull(raw.cac, 0, 100000),
    cacPct: finiteOrNull(raw.cacPct, 0, 100),
    laiFamily: triBoolOrNull(raw.laiFamily),
    apoB: finiteOrNull(raw.apoB, 0, 600),
    lpa: finiteOrNull(raw.lpa, 0, 800),
    metSyndrome: triBoolOrNull(raw.metSyndrome),
    nafldFibrosis: triBoolOrNull(raw.nafldFibrosis),
    fbg: finiteOrNull(raw.fbg, 30, 800),
    waistCm: finiteOrNull(raw.waistCm, 35, 220),
    hsCRP: finiteOrNull(raw.hsCRP, 0, 150),
    triglycerides: finiteOrNull(raw.triglycerides, 10, 10000),
    tgFasting: raw.tgFasting !== false,
    laiInflammatory: Boolean(raw.laiInflammatory),
    laiFemaleSpecific: Boolean(raw.laiFemaleSpecific),
    laiHighPRS: Boolean(raw.laiHighPRS),
    laiAirPollution: Boolean(raw.laiAirPollution),
    laiHIV: Boolean(raw.laiHIV),
  };
}

function getSummaryConfig() {
  const claudeConfigured = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const grokConfigured = Boolean(process.env.XAI_API_KEY?.trim());
  const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim());

  return {
    claudeConfigured,
    grokConfigured,
    geminiConfigured,
    defaultGeminiModel: DEFAULT_GEMINI_MODEL,
    geminiModels: Object.values(GEMINI_MODELS),
    recommendedEngine: claudeConfigured ? 'claude' : grokConfigured ? 'grok' : geminiConfigured ? 'gemini' : 'claude',
  };
}

function buildClinicalContext(input, evaluation) {
  const d = evaluation.derived;
  const lai = evaluation.lai;
  const { pce, prevent, accLifetime } = evaluation.ascvd;
  const q = evaluation.qrisk3;

  return {
    patientProfile: {
      ageYears: input.age,
      sex: input.sex,
      ethnicity: ETHNICITY_LABELS[input.ethnicity] || 'Indian',
      establishedASCVD: input.ascvd,
      bmiKgM2: d.bmi !== null ? Number(d.bmi.toFixed(1)) : null,
      waistCm: input.waistCm,
      bloodPressureMmHg: input.sbp !== null ? `${input.sbp}/${input.dbp ?? 'NA'}` : null,
      severeBPAlert: evaluation.severeBP,
      antihypertensiveTx: input.bpTx,
      statinTx: input.statin,
      smoking: input.smokeCat ? SMOKE_LABELS[input.smokeCat] : 'Unknown',
      smokelessTobacco: input.smokelessTobacco,
      diabetes: input.dmStatus,
      diabetesTargetOrganDamage: input.dmTod,
      ckdStage: input.ckdStage,
      egfr: input.egfr,
      hba1cPct: input.hba1c,
      uacrMgG: input.uacr,
      lipidsMgDl: {
        totalCholesterol: input.tc,
        hdlC: input.hdl,
        ldlC: input.ldl,
        nonHdlC: d.nonHdl,
        tcHdlRatio: d.tcHdlRatio !== null ? Number(d.tcHdlRatio.toFixed(2)) : null,
        triglycerides: input.triglycerides,
        tgSampleState: input.tgFasting ? 'fasting' : 'non-fasting',
        apoB: input.apoB,
        lpa: input.lpa,
      },
      inflammatoryAndImaging: {
        hsCRPMgL: input.hsCRP,
        fbgMgDl: input.fbg,
        cacAgatston: input.cac,
        cacPercentile: input.cacPct,
        lai75thPercentileCacRef: d.cacs75Ref ? d.cacs75Ref.threshold : null,
        subclinicalPlaqueOrLowABI: input.plaque,
        familialHypercholesterolaemia: input.fh,
        recurrentACSPolyvascular: input.recurrent,
        catCRecurrentDespiteLdl30: input.catC,
        metabolicSyndrome: input.metSyndrome,
        nafldFibrosisG2G3: input.nafldFibrosis,
      },
    },
    calculatedProtocols: {
      lai2023ConsensusIV: {
        tier: lai.tier,
        provisional: lai.provisional,
        targets: lai.targets,
        statinStep: lai.statinStep,
        tgGuidance: lai.tgGuidance,
        triggeringCriteria: lai.reasons,
        majorFactors: lai.majorFactors,
        highRiskFeatures: lai.highRiskFeatures,
        riskModifiers: lai.riskModifiers,
        cacsNote: lai.cacsNote,
        reviewFlags: lai.flags,
      },
      ascvdProtocol: {
        pce2013TenYear: pce.eligible
          ? { percent: Number(pce.percent.toFixed(1)), category: pce.category, raceStratum: pce.raceLabel, notes: pce.notes }
          : { unavailable: pce.reason },
        ahaPrevent2024: prevent.eligible10
          ? {
              modelLabel: prevent.modelLabel,
              category10Yr: prevent.category10,
              tenYear: {
                ascvd: Number(prevent.r10.ascvd.toFixed(1)),
                totalCvd: Number(prevent.r10.total_cvd.toFixed(1)),
                heartFailure: Number(prevent.r10.heart_failure.toFixed(1)),
                chd: Number(prevent.r10.chd.toFixed(1)),
                stroke: Number(prevent.r10.stroke.toFixed(1)),
              },
              thirtyYear: prevent.eligible30 && prevent.r30
                ? {
                    ascvd: Number(prevent.r30.ascvd.toFixed(1)),
                    totalCvd: Number(prevent.r30.total_cvd.toFixed(1)),
                    heartFailure: Number(prevent.r30.heart_failure.toFixed(1)),
                  }
                : null,
              notes: prevent.notes,
            }
          : { unavailable: prevent.reason },
        accLegacyLifetime: accLifetime.eligible
          ? { percent: accLifetime.percent, stratum: accLifetime.label }
          : { unavailable: accLifetime.reason },
      },
      qrisk3Protocol: {
        tenYear2017: q.eligible
          ? {
              percent: Number(q.percent.toFixed(1)),
              category: q.category,
              healthyPeerPercent: Number(q.healthyPercent.toFixed(1)),
              relativeRisk: q.relativeRisk !== null ? Number(q.relativeRisk.toFixed(1)) : null,
              activeFactors: q.activeFactors,
              imputations: q.imputations,
            }
          : { unavailable: q.reason },
        lifetimeReference: q.lifetime
          ? { percent: Number(q.lifetime.percent.toFixed(1)), endAge: q.lifetime.endAge }
          : null,
      },
    },
  };
}

const CLINICAL_SYSTEM_PROMPT = `You are a board-certified preventive cardiologist and clinical lipidologist preparing a concise, high-precision ONE-PAGE CLINICAL SUMMARY & ANALYSIS for a physician caring for an adult patient (with particular expertise in Indian / South Asian cardiovascular prevention).

STRICT CLINICAL & FACTUAL RULES:
1. Base every number, risk tier, lipid target, and clinical finding EXCLUSIVELY on the structured protocol calculations provided in the input JSON. Never invent lab values, comorbidities, or risk percentages that are not present in the data.
2. Reconcile all three protocols explicitly:
   - LAI 2023 Consensus Statement IV (India-specific categorical risk tier, Table 3 LDL-C / Non-HDL-C / ApoB targets, Figure 4 lipid intensity, Figure 5 TG pathway).
   - ASCVD Protocol (ACC/AHA PCE 2013 10-year, AHA PREVENT 2024 10-yr & 30-yr CKM risk including HF, and ACC Legacy Lifetime).
   - QRISK3 Protocol (2017 22-variable 10-year CVD risk with Indian/South Asian ethnicity adjustment + healthy-peer relative risk + QRISK3-Lifetime if entered).
3. If severeBPAlert is true (SBP >= 180 or DBP >= 120), set urgencyLevel to "urgent" and lead with acute hypertension safety evaluation before preventive statin titration.
4. Highlight South Asian / Indian clinical nuances whenever relevant (e.g., PCE White/Other equation underestimating South Asian risk, premature CAD risk, central obesity waist thresholds >90 cm M / >80 cm F, Lp(a), ApoB, smokeless tobacco).
5. Keep every section crisp, scannable, and practical so the complete report fits cleanly on a single printed clinical summary page.
6. Return ONLY a valid JSON object matching the exact requested keys (no markdown commentary outside JSON).`;

function buildUserPrompt(clinicalContext) {
  return `Generate the structured one-page clinical summary and cross-protocol analysis JSON for the following calculated patient case.

Required JSON schema (all fields required):
{
  "executiveHeadline": "string (1 decisive sentence summarizing risk tier and primary clinical priority)",
  "urgencyLevel": "routine | priority | urgent",
  "clinicalSynthesis": "string (2-3 crisp sentences synthesizing CKM risk profile and key drivers)",
  "crossProtocolReconciliation": "string (2-4 sentences comparing LAI 2023, ASCVD [PCE/PREVENT/Lifetime], and QRISK3, explicitly explaining concordance or discordance)",
  "lipidManagementPlan": {
    "primaryTargets": "string (exact LDL-C, Non-HDL-C, and ApoB goals from LAI 2023)",
    "estimatedLdlReductionNeeded": "string (concise estimate from current LDL-C to target, or state if baseline LDL-C unavailable/on therapy)",
    "pharmacotherapyStrategy": ["2 to 4 concise, actionable guideline-aligned bullet strings"]
  },
  "nonLipidRiskReduction": ["3 to 5 concise bullet strings covering BP, glycemia/CKM, tobacco, and lifestyle tailored to this case"],
  "diagnosticAndFollowUp": ["3 to 5 concise bullet strings covering missing biomarkers/imaging, 4-8 week lipid recheck, and safety monitoring"],
  "patientCounselingPoints": ["3 to 4 plain-language bullet strings for clinician-patient shared decision-making"],
  "caveatsAndLimitations": ["2 to 3 concise bullet strings covering cross-population calibration limits and decision-support boundaries"]
}

Authoritative patient data and calculated protocol outputs:
${JSON.stringify(clinicalContext, null, 2)}`;
}

function extractJsonObject(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Model returned an empty response.');
  }

  let cleaned = rawText.trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Model output did not contain a valid JSON object.');
  }

  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

function normalizeStringArray(val, fallback) {
  if (!Array.isArray(val)) return fallback;
  const items = val
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, 6);
  return items.length ? items : fallback;
}

function normalizeSummaryPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Parsed summary is not an object.');
  }

  const urgency = ['routine', 'priority', 'urgent'].includes(parsed.urgencyLevel)
    ? parsed.urgencyLevel
    : 'priority';

  const lipid = parsed.lipidManagementPlan && typeof parsed.lipidManagementPlan === 'object'
    ? parsed.lipidManagementPlan
    : {};

  return {
    executiveHeadline: typeof parsed.executiveHeadline === 'string' && parsed.executiveHeadline.trim()
      ? parsed.executiveHeadline.trim()
      : 'Multi-protocol cardiovascular risk assessment completed.',
    urgencyLevel: urgency,
    clinicalSynthesis: typeof parsed.clinicalSynthesis === 'string' && parsed.clinicalSynthesis.trim()
      ? parsed.clinicalSynthesis.trim()
      : 'Review calculated protocol outputs alongside clinical history and pending biomarkers.',
    crossProtocolReconciliation: typeof parsed.crossProtocolReconciliation === 'string' && parsed.crossProtocolReconciliation.trim()
      ? parsed.crossProtocolReconciliation.trim()
      : 'Compare LAI 2023 categorical risk tier with ASCVD (PCE/PREVENT) and QRISK3 estimates.',
    lipidManagementPlan: {
      primaryTargets: typeof lipid.primaryTargets === 'string' && lipid.primaryTargets.trim()
        ? lipid.primaryTargets.trim()
        : 'Align LDL-C, Non-HDL-C, and ApoB goals with the active LAI 2023 risk category.',
      estimatedLdlReductionNeeded: typeof lipid.estimatedLdlReductionNeeded === 'string' && lipid.estimatedLdlReductionNeeded.trim()
        ? lipid.estimatedLdlReductionNeeded.trim()
        : 'Confirm baseline untreated LDL-C to calculate required percentage reduction.',
      pharmacotherapyStrategy: normalizeStringArray(lipid.pharmacotherapyStrategy, [
        'Titrate statin and non-statin therapy per LAI 2023 Figure 4 based on distance to LDL-C goal.',
      ]),
    },
    nonLipidRiskReduction: normalizeStringArray(parsed.nonLipidRiskReduction, [
      'Optimize blood pressure, glycemic control, tobacco cessation, and cardiometabolic lifestyle factors.',
    ]),
    diagnosticAndFollowUp: normalizeStringArray(parsed.diagnosticAndFollowUp, [
      'Repeat fasting lipid profile in 4–8 weeks after initiating or modifying lipid-lowering therapy.',
    ]),
    patientCounselingPoints: normalizeStringArray(parsed.patientCounselingPoints, [
      'Discuss short-term and lifetime cardiovascular risk together to support shared treatment decisions.',
    ]),
    caveatsAndLimitations: normalizeStringArray(parsed.caveatsAndLimitations, [
      'Clinical decision-support synthesis only; validate against source guidelines and individual patient context.',
    ]),
  };
}

async function callHostedModel(engine, clinicalContext) {
  const provider = HOSTED_MODELS[engine];
  const apiKey = process.env[provider.keyEnv]?.trim();
  const model = process.env[provider.modelEnv]?.trim() || provider.defaultModel;
  if (!apiKey) {
    throw Object.assign(new Error(`${provider.label} requires ${provider.keyEnv} on the server.`), {
      statusCode: 503,
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }

  const isClaude = engine === 'claude';
  const userMessage = { role: 'user', content: buildUserPrompt(clinicalContext) };
  const authHeaders = isClaude
    ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    : { Authorization: `Bearer ${apiKey}` };
  const requestBody = isClaude
    ? { model, max_tokens: 2300, system: CLINICAL_SYSTEM_PROMPT, messages: [userMessage] }
    : {
        model,
        max_completion_tokens: 2300,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: CLINICAL_SYSTEM_PROMPT }, userMessage],
      };

  let data;
  try {
    const response = await fetch(provider.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(requestBody),
      redirect: 'error',
      signal: AbortSignal.timeout(40_000),
    });
    if (!response.ok) {
      throw Object.assign(new Error(`${provider.label} returned HTTP ${response.status}. Check the server key, model access, and quota.`), {
        statusCode: 502,
        code: 'PROVIDER_UPSTREAM_ERROR',
      });
    }
    data = await response.json();
  } catch (error) {
    if (error.statusCode) throw error;
    const timedOut = error.name === 'TimeoutError';
    throw Object.assign(new Error(timedOut
      ? `${provider.label} timed out. Try again.`
      : `Could not read a response from ${provider.label}. Try again.`), {
      statusCode: timedOut ? 504 : 502,
      code: timedOut ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UPSTREAM_ERROR',
    });
  }

  let summary;
  try {
    const content = isClaude
      ? data.content?.filter((block) => block.type === 'text').map((block) => block.text).join('')
      : data.choices?.[0]?.message?.content;
    if (data.stop_reason === 'max_tokens' || data.choices?.[0]?.finish_reason === 'length') {
      throw new Error('Incomplete output');
    }
    const parsed = extractJsonObject(content);
    if (!['executiveHeadline', 'clinicalSynthesis', 'crossProtocolReconciliation'].every(
      (field) => typeof parsed[field] === 'string' && parsed[field].trim()
    )) {
      throw new Error('Missing report sections');
    }
    summary = normalizeSummaryPayload(parsed);
  } catch {
    throw Object.assign(new Error(`${provider.label} did not return a usable one-page report. Try again.`), {
      statusCode: 502,
      code: 'INVALID_MODEL_RESPONSE',
    });
  }

  return {
    summary,
    meta: { engine, providerLabel: provider.label, modelId: data.model || model, generatedAt: new Date().toISOString() },
  };
}

async function callGeminiModel(clinicalContext, requestedVariant) {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('GEMINI_API_KEY is not configured on the server. Add it in the deployment environment settings.'),
      { statusCode: 503, code: 'GEMINI_NOT_CONFIGURED' }
    );
  }

  const selectedModel = GEMINI_MODELS[requestedVariant] ? requestedVariant : DEFAULT_GEMINI_MODEL;
  const modelMeta = GEMINI_MODELS[selectedModel];

  const { GoogleGenAI, Type } = await import('@google/genai');
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      executiveHeadline: { type: Type.STRING },
      urgencyLevel: { type: Type.STRING, enum: ['routine', 'priority', 'urgent'] },
      clinicalSynthesis: { type: Type.STRING },
      crossProtocolReconciliation: { type: Type.STRING },
      lipidManagementPlan: {
        type: Type.OBJECT,
        properties: {
          primaryTargets: { type: Type.STRING },
          estimatedLdlReductionNeeded: { type: Type.STRING },
          pharmacotherapyStrategy: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['primaryTargets', 'estimatedLdlReductionNeeded', 'pharmacotherapyStrategy'],
      },
      nonLipidRiskReduction: { type: Type.ARRAY, items: { type: Type.STRING } },
      diagnosticAndFollowUp: { type: Type.ARRAY, items: { type: Type.STRING } },
      patientCounselingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
      caveatsAndLimitations: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'executiveHeadline',
      'urgencyLevel',
      'clinicalSynthesis',
      'crossProtocolReconciliation',
      'lipidManagementPlan',
      'nonLipidRiskReduction',
      'diagnosticAndFollowUp',
      'patientCounselingPoints',
      'caveatsAndLimitations',
    ],
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model: selectedModel,
      contents: buildUserPrompt(clinicalContext),
      config: {
        systemInstruction: CLINICAL_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
  } catch (err) {
    let cleanMsg = err && typeof err.message === 'string' ? err.message : 'Upstream Gemini API request failed.';
    try {
      const parsedErr = JSON.parse(cleanMsg);
      if (parsedErr && parsedErr.error && typeof parsedErr.error.message === 'string') {
        cleanMsg = parsedErr.error.message;
      }
    } catch {
      // Keep original message if not JSON
    }
    throw Object.assign(new Error(`Gemini summary generation failed: ${cleanMsg.slice(0, 320)}`), {
      statusCode: 502,
      code: 'GEMINI_UPSTREAM_ERROR',
    });
  }

  const parsed = extractJsonObject(response.text || '');
  return {
    summary: normalizeSummaryPayload(parsed),
    meta: {
      engine: 'gemini',
      providerLabel: modelMeta.shortLabel,
      modelId: selectedModel,
      generatedAt: new Date().toISOString(),
    },
  };
}

async function generateClinicalOnePager({ input, engine = getSummaryConfig().recommendedEngine, geminiVariant }) {
  const sanitized = sanitizeClinicalInput(input);
  const evaluation = RiskEngines.evaluateAllProtocols(sanitized, PREVENT_COEFFS);

  if (evaluation.status === 'conflict') {
    throw Object.assign(
      new Error(`Resolve clinical input conflicts before generating a summary: ${evaluation.conflicts.join(' ')}`),
      { statusCode: 400, code: 'CLINICAL_INPUT_CONFLICT' }
    );
  }

  const clinicalContext = buildClinicalContext(sanitized, evaluation);
  if (!['claude', 'grok', 'gemini'].includes(engine)) {
    throw Object.assign(new Error('Select Claude, Grok, or Gemini for the one-pager.'), {
      statusCode: 400,
      code: 'UNSUPPORTED_ENGINE',
    });
  }
  const result = engine === 'gemini'
    ? await callGeminiModel(clinicalContext, geminiVariant)
    : await callHostedModel(engine, clinicalContext);

  return {
    summary: result.summary,
    meta: result.meta,
    snapshot: {
      age: sanitized.age,
      sex: sanitized.sex,
      ethnicity: ETHNICITY_LABELS[sanitized.ethnicity] || 'Indian',
      laiTier: evaluation.lai.tier,
      laiTone: evaluation.lai.tone,
      ldlTarget: evaluation.lai.targets.ldl,
      nonHdlTarget: evaluation.lai.targets.nonHdl,
      apoBTarget: evaluation.lai.targets.apoB,
      pce10Yr: evaluation.ascvd.pce.eligible ? Number(evaluation.ascvd.pce.percent.toFixed(1)) : null,
      prevent10Yr: evaluation.ascvd.prevent.eligible10 ? Number(evaluation.ascvd.prevent.r10.ascvd.toFixed(1)) : null,
      prevent30Yr: evaluation.ascvd.prevent.eligible30 && evaluation.ascvd.prevent.r30
        ? Number(evaluation.ascvd.prevent.r30.ascvd.toFixed(1))
        : null,
      accLifetime: evaluation.ascvd.accLifetime.eligible ? evaluation.ascvd.accLifetime.percent : null,
      qrisk10Yr: evaluation.qrisk3.eligible ? Number(evaluation.qrisk3.percent.toFixed(1)) : null,
      qriskLifetime: evaluation.qrisk3.lifetime ? Number(evaluation.qrisk3.lifetime.percent.toFixed(1)) : null,
      severeBP: evaluation.severeBP,
    },
  };
}

module.exports = {
  getSummaryConfig,
  generateClinicalOnePager,
  sanitizeClinicalInput,
};
