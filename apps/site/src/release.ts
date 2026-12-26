/** Set this to true once the packages are on npm. All install commands on the site follow it. */
export const ON_NPM: boolean = false;

/** The source of a page with only the words that hold today, for "Copy page" and the text files for assistants. */
export const today = (src: string) =>
  src.replace(/<(BeforeNpm|OnNpm)>\n*([\s\S]*?)<\/\1>(\n*)/g, (_, tag: string, inner: string, gap: string) => ((tag === "OnNpm") === ON_NPM ? inner + gap : "")).replace(/\n{3,}/g, "\n\n");
