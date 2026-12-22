export type AskQuestionType = "single" | "multi" | "preview";

export interface AskOption {
  description?: string;
  freeform?: boolean;
  label: string;
  preview?: string;
  recommended?: boolean;
  value: string;
}

export interface AskQuestionInput {
  id: string;
  label?: string;
  options: AskOption[];
  prompt: string;
  required?: boolean;
  type?: AskQuestionType;
}

export interface AskParams {
  questions: AskQuestionInput[];
  title?: string;
}

export interface AskValidationIssue {
  message: string;
  path: string;
}

interface AskValidationError {
  issues: AskValidationIssue[];
  kind: "invalid_input";
}

export interface AskQuestion extends Omit<AskQuestionInput, "type" | "required" | "label"> {
  label: string;
  presentedType?: AskQuestionType;
  requestedType?: AskQuestionType;
  required: boolean;
  type: AskQuestionType;
}

export interface AskSelectedOption {
  index: number;
  label: string;
  value: string;
}

export interface AskStateAnswer {
  customSelected?: boolean;
  customText?: string;
  note?: string;
  optionNotes?: Record<string, string>;
  selected: AskSelectedOption[];
  /** The user chose not to answer. Committing an answer clears it. */
  skipped?: boolean;
}

export interface AskResultAnswer {
  customText?: string;
  indices: number[];
  labels: string[];
  note?: string;
  optionNotes?: Record<string, string>;
  skipped?: boolean;
  values: string[];
}

interface AskQuestionSummary {
  id: string;
  label: string;
  presentedType?: AskQuestionType;
  prompt: string;
  type: AskQuestionType;
}

interface AskElaborationQuestionContext extends AskQuestionSummary {
  options: AskOption[];
}

interface AskElaborationQuestionItem {
  answer?: AskResultAnswer;
  answered: boolean;
  note: string;
  question: AskElaborationQuestionContext;
  target: {
    kind: "question";
  };
}

interface AskElaborationOptionItem {
  answer?: AskResultAnswer;
  answered: boolean;
  note: string;
  option: AskOption;
  question: AskElaborationQuestionContext;
  selected: boolean;
  target: {
    kind: "option";
    optionValue: string;
  };
}

type AskElaborationItem = AskElaborationQuestionItem | AskElaborationOptionItem;

export interface AskElaborationPayload {
  instruction: string;
  items: AskElaborationItem[];
  nextAction: "clarify" | "clarify_then_reask";
}

interface AskContinuationQuestionState {
  status: "answered" | "needs_clarification" | "skipped" | "unanswered";
}

export interface AskContinuationPayload {
  affectedQuestionIds: string[];
  preservedAnswers: Record<string, AskResultAnswer>;
  questionStates: Record<string, AskContinuationQuestionState>;
  strategy: "refine_only" | "resume";
}

export interface AskResult {
  answers: Record<string, AskResultAnswer>;
  cancelled: boolean;
  /** What the user wants the agent to know about cancelling. */
  cancelReason?: string;
  continuation?: AskContinuationPayload;
  elaboration?: AskElaborationPayload;
  error?: AskValidationError;
  mode: "submit" | "elaborate";
  questions: AskQuestionSummary[];
  /** Nobody touched the form before `behaviour.questionTimeoutSeconds` ran out. */
  timedOut?: boolean;
  title?: string;
}

export type ViewState =
  | { kind: "navigate" }
  | { kind: "submit" }
  | { kind: "cancelReason" }
  | { kind: "input"; questionId: string }
  | { kind: "note"; questionId: string; optionValue?: string };

export interface AskState {
  activeOptionIndex: number;
  activeSubmitActionIndex: number;
  activeTabIndex: number;
  answers: Record<string, AskStateAnswer>;
  cancelled: boolean;
  /** A draft until the flow is cancelled with it. */
  cancelReason?: string;
  completed: boolean;
  mode: "submit" | "elaborate";
  questions: AskQuestion[];
  timedOut?: boolean;
  title?: string;
  view: ViewState;
}

export interface AskDisplayOption extends AskOption {
  isCustomOption?: boolean;
  isFreeformOnlyOption?: boolean;
}
