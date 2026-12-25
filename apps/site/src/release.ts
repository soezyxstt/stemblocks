/** Set this to true once the packages are on npm. All install commands on the site follow it. */
export const ON_NPM: boolean = false;

/** The source of a page with only the words that hold today, for "Copy page" and the text files for assistants. */
export const today = (src: string) =>
  src.replace(ON_NPM ? /<BeforeNpm>[\s\S]*?<\/BeforeNpm>\n*/g : /<OnNpm>[\s\S]*?<\/OnNpm>\n*/g, "").replace(/<(?:BeforeNpm|OnNpm)>\n*|<\/(?:BeforeNpm|OnNpm)>/g, "").replace(/\n{3,}/g, "\n\n");
