/** Whether `value` looks like what `answerVersion` of shared gives. */
export function isAnswerVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,9}\??$/.test(value);
}
