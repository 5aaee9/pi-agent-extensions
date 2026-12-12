import type {
  AskOption,
  AskParams,
  AskQuestion,
  AskQuestionInput,
  AskValidationIssue,
} from "../types.ts";

const VALUE_WORD_SEPARATOR_PATTERN = /[_\s-]+/g;

export interface ValidationOptions {
  allowFreeform?: boolean;
  presentSingleAsMulti?: boolean;
}

export function normalizeQuestions(
  params: AskParams,
  options: ValidationOptions = {},
): AskQuestion[] {
  const issues = collectValidationIssues(params, options);
  if (issues.length > 0) {
    throw new Error(issues[0]?.message ?? "Invalid ask_user_question payload");
  }
  return normalizeValidatedQuestions(params, options);
}

export function normalizeValidatedQuestions(
  params: AskParams,
  options: ValidationOptions = {},
): AskQuestion[] {
  return params.questions.map((question, index) => normalizeQuestion(question, index, options));
}

export function collectValidationIssues(
  params: AskParams,
  options: ValidationOptions = {},
): AskValidationIssue[] {
  const issues: AskValidationIssue[] = [];
  if (params.questions.length === 0) {
    issues.push({ path: "questions", message: "At least one question is required" });
    return issues;
  }

  const questionIds = new Set<string>();
  for (let questionIndex = 0; questionIndex < params.questions.length; questionIndex++) {
    validateQuestion(params.questions[questionIndex], questionIndex, questionIds, issues, options);
  }
  return issues;
}

export function prepareAskParams(input: unknown): unknown {
  if (!(isRecord(input) && Array.isArray(input.questions))) {
    return input;
  }
  return {
    ...input,
    questions: input.questions.map((question) =>
      isRecord(question) && Array.isArray(question.options)
        ? { ...question, options: question.options.map(prepareOption) }
        : question,
    ),
  };
}

function prepareOption(input: unknown): unknown {
  if (!isRecord(input)) {
    return input;
  }
  if (input.label !== undefined && !(typeof input.label === "string" && !input.label.trim())) {
    return input;
  }
  if (typeof input.value !== "string") {
    return input;
  }
  const words = input.value.replace(VALUE_WORD_SEPARATOR_PATTERN, " ").trim();
  if (!words) {
    return input;
  }
  return {
    ...input,
    label: words.charAt(0).toUpperCase() + words.slice(1),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeQuestion(
  question: AskQuestionInput,
  index: number,
  options: ValidationOptions,
): AskQuestion {
  const requestedType = normalizeQuestionType(question.type);
  const presentedType =
    options.presentSingleAsMulti && requestedType === "single" ? "multi" : requestedType;
  return {
    id: question.id.trim(),
    label: question.label?.trim() || `Q${index + 1}`,
    prompt: question.prompt.trim(),
    type: presentedType,
    ...(presentedType === requestedType ? {} : { requestedType, presentedType }),
    required: question.required ?? false,
    options: question.options.map(normalizeOption),
  };
}

function normalizeOption(option: AskOption): AskOption {
  return {
    value: option.value.trim(),
    label: option.label.trim(),
    description: option.description?.trim() || undefined,
    preview: option.preview?.trim() || undefined,
    ...(option.recommended === undefined ? {} : { recommended: option.recommended }),
    ...(option.freeform ? { freeform: true } : {}),
  };
}

function validateQuestion(
  question: AskQuestionInput,
  questionIndex: number,
  questionIds: Set<string>,
  issues: AskValidationIssue[],
  options: ValidationOptions,
): void {
  const questionNumber = questionIndex + 1;
  const questionPath = `questions[${questionIndex}]`;
  const questionId = question.id?.trim();
  const questionType = normalizeQuestionType(question.type);

  if (
    question.type !== undefined &&
    question.type !== "single" &&
    question.type !== "multi" &&
    question.type !== "preview"
  ) {
    issues.push({
      path: `${questionPath}.type`,
      message: `Question ${questionNumber}: invalid type ${JSON.stringify(question.type)}; expected "single", "multi", or "preview"`,
    });
  }

  if (!questionId) {
    issues.push({
      path: `${questionPath}.id`,
      message: `Question ${questionNumber}: id is required`,
    });
  } else if (questionIds.has(questionId)) {
    issues.push({
      path: `${questionPath}.id`,
      message: `Question ${questionNumber}: duplicate question id "${questionId}"`,
    });
  } else {
    questionIds.add(questionId);
  }

  if (!question.prompt?.trim()) {
    issues.push({
      path: `${questionPath}.prompt`,
      message: `Question ${questionNumber}: prompt is required`,
    });
  }

  if (question.options.length === 0) {
    issues.push({
      path: `${questionPath}.options`,
      message: `Question ${questionNumber}: at least one option is required`,
    });
  }

  let freeformCount = 0;
  for (const option of question.options) {
    if (option.freeform) {
      freeformCount += 1;
    }
  }
  if (freeformCount > 0) {
    if (!options.allowFreeform) {
      issues.push({
        path: `${questionPath}.options`,
        message: `Question ${questionNumber}: freeform options are only supported for /answer forms`,
      });
    } else if (freeformCount > 1 || question.options.length > 1) {
      issues.push({
        path: `${questionPath}.options`,
        message: `Question ${questionNumber}: freeform options must be the only option`,
      });
    }
  }

  const optionValues = new Set<string>();
  for (let optionIndex = 0; optionIndex < question.options.length; optionIndex++) {
    const option = question.options[optionIndex];
    const optionPath = `${questionPath}.options[${optionIndex}]`;
    const prefix = `Question ${questionNumber}, option ${optionIndex + 1}`;
    const optionValue = option.value?.trim();

    if (!optionValue) {
      issues.push({ path: `${optionPath}.value`, message: `${prefix}: value is required` });
    } else if (optionValues.has(optionValue)) {
      issues.push({
        path: `${optionPath}.value`,
        message: `${prefix}: duplicate option value "${optionValue}"`,
      });
    } else {
      optionValues.add(optionValue);
    }

    if (!option.label?.trim()) {
      issues.push({ path: `${optionPath}.label`, message: `${prefix}: label is required` });
    }

    if (questionType === "preview" && !option.preview?.trim()) {
      issues.push({
        path: `${optionPath}.preview`,
        message: `${prefix}: preview questions require preview text for every option; add preview text or use type "single" instead`,
      });
    }
  }
}

function normalizeQuestionType(value: AskQuestionInput["type"]): AskQuestion["type"] {
  return value === "multi" || value === "preview" ? value : "single";
}
