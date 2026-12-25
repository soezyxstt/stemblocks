/**
 * The one place where the Studio reaches into the core beyond its public entry points. When the
 * core exports its format table and its formula parser, only this file changes.
 */
export { BINDERS, BUILTINS, CONSTANTS, compile, ExprError, nearest, parse, Scope, type Ast } from "../../../../../packages/core/src/expr.ts";
export { READS } from "../../../../../packages/core/src/field.ts";
export { applyPatch, print, tooLarge, type Patch } from "../../../../../packages/core/src/patch.ts";
export { choices, COMMON, DOC, inputKind, KINDS, MAPS, MATERIALS, NODES, ownType, TAKEN, TONES, typeIn, type Field, type Fields } from "../../../../../packages/core/src/spec.ts";
export { styleFields } from "../../../../../packages/core/src/style.ts";
export { ownerOf } from "../../../../../packages/core/src/parts.ts";
export { inside, localsOf, plus, renameIn, slotOf, visit, type Visit } from "../../../../../packages/core/src/walk.ts";
export type { Issue, SceneNode, StemDoc } from "../../../../../packages/core/src/types.ts";
export { formatList, formatOf, noFormat } from "../../../../../packages/core/src/format.ts";
export { compileBlock, compiled } from "../../../../../packages/core/src/block.ts";
export type { Report } from "../../../../../packages/core/src/check.ts";
export { liveIn, MATHS } from "../../../../../packages/core/src/text.ts";
export { VOCABS } from "../../../../../packages/core/src/vocabularies.ts";
