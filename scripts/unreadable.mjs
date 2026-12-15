// The one place a script drops an error on purpose. Each call names the answer that a failed read
// counts as, so the reader knows what ignoring the error means there.

/**
 * What `read` returns, or `answer` when it throws. Use it for a read whose failure means the same as
 * a known answer, such as a path that cannot be read and so counts as no file.
 * @template T
 * @param {T} answer
 * @param {() => T} read
 * @returns {T}
 */
export function unreadableAs(answer, read) {
  try {
    return read();
  } catch {
    return answer;
  }
}
