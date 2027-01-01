import { isModelId } from "./machine/hf.ts";

/**
 * A model whose owner wants a signature at Hugging Face first. The person signs there with their own account, and the
 * model is read with that access, for the one run. RightNow never signs for anybody, and neither does an agent. The words
 * are the Start page's own, so a person hears the same two steps there, in a terminal and from their agent.
 */
export const SIGNATURE_STEPS = ["sign", "accept", "owner_reviews", "owner_refused", "connect_again"] as const;
export interface Signature {
  /** `unknown`: a step of a newer RightNow. Then the model's page alone is said. */
  step: (typeof SIGNATURE_STEPS)[number] | "unknown";
  page: string;
  /** Beside `accept`: the owner approves each account by hand, so somebody who signed already waits for them. */
  manual?: true;
  look_again_s?: number;
}
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** The one page where a person signs: made of the name they asked about, never taken from an answer. */
const pageOf = (model: string): string | null => (isModelId(model) ? `https://huggingface.co/${model}` : null);

export function readSignature(v: unknown, model: string): Signature | null {
  const o = obj(v), page = pageOf(model), again = o?.look_again_s;
  if (o === null || page === null || typeof o.step !== "string") return null;
  const step = SIGNATURE_STEPS.find(s => s === o.step) ?? "unknown";
  return { step, page, ...(step === "accept" && o.manual === true && { manual: true as const }),
    ...(typeof again === "number" && Number.isInteger(again) && again >= 1 && again <= 3_600 && { look_again_s: again }) };
}

/**
 * How many seconds until a wait looks again: as RightNow asks, never under 20, and never under a minute after the first
 * two, as the page does. null: waiting changes nothing here.
 */
export function nextLook(s: Signature, waitedS: number): number | null {
  if (s.step === "owner_reviews" || s.step === "owner_refused" || s.step === "unknown") return null;
  return Math.max(waitedS >= 120 ? 60 : 20, s.look_again_s ?? 0);
}

export const SIGNATURE_WORDS = {
  title: "This model's owner wants your signature first.",
  accept: "Accept on the model's page",
  connect: "Connect your Hugging Face account",
  connected: "Hugging Face is connected",
  thisAccount: "This Hugging Face account has not signed for the model. Sign there with it, or connect the other one.",
  manual: "Its owner approves each account by hand. If you signed already, wait for their yes.",
  reviews: "You signed. The model's owner has to say yes. We look again by ourselves and send you a mail.",
  refused: "The model's owner turned this account down, and Hugging Face takes no second request. Connect another account, or choose another model.",
  again: "Hugging Face no longer lets us read this model for you. Connect again.",
} as const;
/** The lines for a person. `connect`: the Start page, where they connect their account. */
export function signatureLines(s: Signature, connect: string): string[] {
  const w = SIGNATURE_WORDS, accept = `1. ${w.accept}: ${s.page}`;
  if (s.step === "owner_reviews") return [w.reviews];
  if (s.step === "owner_refused") return [w.refused];
  if (s.step === "connect_again") return [w.again, `1. ${w.connect}: ${connect}`];
  if (s.step === "accept") return [w.thisAccount, accept, `2. ${w.connected}. To connect the other one: ${connect}`, ...(s.manual ? [w.manual] : [])];
  return s.step === "sign" ? [w.title, accept, `2. ${w.connect}: ${connect}`] : [w.title, `The model's page: ${s.page}`];
}

const NEVER = "Never accept, sign or connect for them, and never ask for a Hugging Face token.";
/** What an agent does with it. The addresses are in human.say, never here: they carry the model's name. */
export function signatureStep(s: Signature): string {
  if (s.step === "owner_reviews") return `Tell the person: ${SIGNATURE_WORDS.reviews} Do not wait. Run the same check again once they have that mail.`;
  if (s.step === "owner_refused") return `Tell the person: ${SIGNATURE_WORDS.refused} Never choose one for them.`;
  if (s.step === "unknown") return `${SIGNATURE_WORDS.title} Show the person human.say word for word, with the address. ${NEVER} Run the same check again once they did.`;
  return `${s.step === "sign" ? SIGNATURE_WORDS.title : s.step === "accept" ? SIGNATURE_WORDS.thisAccount : SIGNATURE_WORDS.again} Show the person human.say word for word, with every step and address in it. ${NEVER} Then end your turn. Once they say that it is done, run human.after_they_pressed: it looks again by itself and ends with the ordinary check.`;
}

/** A licence that limits the use. The person confirms on the Start page that theirs is allowed. RightNow judges none. */
export interface Licence { id: string; /** Never beside own_terms: then it is a stranger's text. */ name?: string; page: string; own_terms?: true }
export function readLicence(v: unknown, model: string): Licence | null {
  const o = obj(v), page = pageOf(model);
  if (o === null || page === null || typeof o.id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,60}$/.test(o.id)) return null;
  if (o.own_terms === true) return { id: o.id, page, own_terms: true };
  return { id: o.id, name: typeof o.name === "string" && /^[A-Za-z0-9][A-Za-z0-9 .+()-]{0,59}$/.test(o.name) ? o.name : o.id, page };
}
export const licenceSay = (l: Licence): string => l.own_terms
  ? "This model has a licence of its own. On the Start page you confirm that you read it and may use this model for what you plan."
  : `The licence of this model, ${l.name}, limits how it may be used. On the Start page you confirm that you may use it for what you plan.`;

/** A licence that limits business use, beside a company's run (2.6.30). A fact alone: nothing is confirmed on the Start page for it, so nobody is told that they do. Where they do, RightNow sends `licence`. */
export interface LicenceNote { id: string; name: string; page: string }
/** Whole or not at all: a name outside its form is a stranger's text, and then there is no line. RightNow's own sentence beside it is never read. */
export function readLicenceNote(v: unknown, model: string): LicenceNote | null {
  const l = readLicence(v, model);
  return l && l.name !== undefined && l.name === obj(v)?.name ? { id: l.id, name: l.name, page: l.page } : null;
}
/** Without the address: that carries the model's name, so it stands in its own member and on a line of its own. */
export const licenceNoteSay = (n: LicenceNote): string => `The page of this model on Hugging Face names the licence ${n.name}, which limits business use. Whether yours fits is for you to check.`;

/** Its owner closed it to a region, and Hugging Face judges by the address that asks, which is RightNow's. */
export const REGION_CLOSED = { fact: "The owner of this model does not offer it in the EU, so we do not start it.", step: "Choose another model." } as const;

/** OFF until the day such models open for everybody. Then every sentence below changes at once, and none says any more that a run takes only open ones. */
export const GATED_MODELS_OPEN: boolean = false;
/** A run could read the model at its start and no longer. The owner took it back, the connection ended or the model was closed: the answer names none, and a check does. So no sentence asks whether it is public. */
const LOST = "Check it again before you start: the check says what is missing.";
export const gatedWords = (open: boolean) => open ? {
  exact: { fact: SIGNATURE_WORDS.title, step: "Sign for it on its Hugging Face page, then check it again." },
  reads: "A run reads public models, and one that wants a signature once you signed for it.",
  refused: "This model's owner wants your signature first. Check it with rightnow check: it names each step.",
  repository: "this model again, once you signed for it on Hugging Face",
  unread: { line: "We could not open this model. It is private, your access to it ended, or this revision does not exist.", next: "Check it again. The check says what is missing." },
  lost: LOST,
  notRead: { fact: "It can be private, or spelled another way on its Hugging Face page.", step: "Compare the name there." },
  guide: "- A run reads public Hugging Face models, and one that wants a signature once the person signed for it. Theirs is private or only on their disk: ask for the public model it is made from, and run rightnow check ORG/PRIVATE --made-from ORG/PUBLIC --gpu here on the computer with their GPU. After their yes it downloads a private one with their own Hugging Face sign-in. A folder goes in place of ORG/PRIVATE. The check says whether a run on it can start. Its files stay there. Never upload a model, make one public or ask for a token.",
} : {
  exact: { fact: "This model is gated.", step: "Choose an open one." },
  reads: "A run reads public models. For one that wants a signature, the check says whether it can start.",
  refused: "A run needs a public model, and this one is gated on Hugging Face. Check a public model with rightnow check.",
  repository: "a model that is not gated",
  unread: { line: "We could not open this model. It is private or gated, or this revision does not exist.", next: "Try a public model." },
  lost: LOST,
  notRead: { fact: "It can be private, gated, or spelled another way on its Hugging Face page.", step: "Compare the name there, or choose an open model." },
  guide: "- A run reads public Hugging Face models. For one that wants a signature the check says whether it can start and what is missing. Theirs is private or only on their disk: ask for the public model it is made from, and run rightnow check ORG/PRIVATE --made-from ORG/PUBLIC --gpu here on the computer with their GPU. After their yes it downloads a private one with their own Hugging Face sign-in. A folder goes in place of ORG/PRIVATE. The check says whether a run on it can start. Its files stay there. Never upload a model, make one public or ask for a token.",
};
export const GATED = gatedWords(GATED_MODELS_OPEN);
