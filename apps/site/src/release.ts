/** Set this to true once the packages are on npm. All install commands on the site follow it. */
export const ON_NPM: boolean = false;

/** The source of a page with only the words that hold today, for "Copy page" and the text files for assistants. */
export const today = (src: string) => {
  // Text, then for each tag its name, what is in it and the lines after it, then text again
  const parts = src.split(/<(BeforeNpm|OnNpm)>\n*([\s\S]*?)<\/\1>(\n*)/);
  const holds = (i: number) => (parts[i - (i % 4) + 1] === "OnNpm") === ON_NPM;
  return parts.filter((_, i) => i % 4 === 0 || (i % 4 > 1 && holds(i))).join("").replace(/\n{3,}/g, "\n\n");
};
