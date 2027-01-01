import { kindHint, nearest, syntaxHint, usage } from "./hints.mjs";
import { MATH_FUNCTIONS, MATH_FUNCTIONS_05, MATH_PI } from "../standard-library/math.mjs";

const UNITS = {
  mm: ["length", 1], cm: ["length", 10], m: ["length", 1000],
  deg: ["angle", 1], rad: ["angle", 180 / Math.PI]
};

const SHAPES = {
  box: ["length", "length", "length"],
  cylinder: ["length", "length", "scalar"],
  tube: ["length", "length", "length", "scalar"],
  extrude: null, lathe: null, // Variable profile sizes.
  loft: ["scalar", "length", "length", "length", "angle", "scalar"],
  asset: ["scalar", "angle"]
};

// Dialect 0.5 shapes and edge clauses. Size and segment ranges belong to the kernel.
const SHAPES_05 = {
  sphere: ["length", "scalar"],
  cone: ["length", "length", "length", "scalar"]
};
const EDGES = { chamfer: ["length"], fillet: ["length", "scalar"] };
const EDGED = ["box", "cylinder"];

// Binary operator precedence. `not` sits between `and` and the comparisons.
const ARITHMETIC = [["+", 5], ["-", 5], ["*", 6], ["/", 6]];
const COMPARISONS = ["<", "<=", ">", ">=", "==", "!="];
const OPERATORS = new Map([...ARITHMETIC, ["or", 1], ["and", 2], ...COMPARISONS.map(op => [op, 4])]);
const OPERATORS_04 = new Map(ARITHMETIC);
const NOT = 3, UNARY = 7;

const RESERVED = new Set([
  "solidtext", "scene", "param", "let", "fn", "part", "group", "repeat",
  "at", "rotate", "spin", "color", "pi",
  ...Object.keys(UNITS), ...Object.keys(MATH_FUNCTIONS), ...Object.keys(SHAPES)
]);

// Each dialect keeps every earlier source valid and only adds its own words.
const DIALECTS = ["0.2", "0.3", "0.4", "0.5", "0.6"];
// Work budgets. Dialect 0.6 targets instanced scenes; compile() selects one set per run.
const STANDARD = { steps: 100000, calls: 32768, parts: 512 };
const LARGE = { steps: 3000000, calls: 500000, parts: 20000 };
let caps = STANDARD;
const ADDED_WORDS = { "0.6": ["glow", "pipe", "density"], "0.3": ["component", "instance", "assetPart"], "0.4": ["hole", "holes", "material"],
  "0.5": ["true", "false", "if", "else", "not", "and", "or",
    ...Object.keys(SHAPES_05), ...Object.keys(EDGES), ...Object.keys(MATH_FUNCTIONS_05)] };
const PERFORATED = ["box", "cylinder", "extrude"];
const MAX_HOLES = 64;
const since = (dialect, version) => DIALECTS.indexOf(dialect) >= DIALECTS.indexOf(version);
const reservedIn = (dialect, name) => RESERVED.has(name) ||
  Object.entries(ADDED_WORDS).some(([version, words]) => since(dialect, version) && words.includes(name));

const ORIGIN = { line: 1, column: 1 };

function fail(token, code, message, hint) {
  const { line, column } = token;
  throw Object.assign(new SyntaxError(message), { code, line, column }, hint ? { hint } : {});
}

function lex(source) {
  if (typeof source !== "string") fail(ORIGIN, "SOURCE", "Expected a source string.");
  if (source.length > 32768 || new TextEncoder().encode(source).length > 32768) {
    fail(ORIGIN, "LIMIT", "Source exceeds 32768 UTF-8 bytes.");
  }
  if (!source.isWellFormed()) fail(ORIGIN, "SOURCE", "Unpaired Unicode surrogate.");
  const tokens = [];
  const scan = /[ \t]+|\/\/[^\r\n]*|\r\n?|\n|[A-Za-z][A-Za-z0-9_]*|[0-9]+(?:\.[0-9]+)?[A-Za-z0-9_]*|#[A-Za-z0-9_]*|[<>=!]=|[{}=(),;+\-*/<>]/y;
  let start = 0, line = 1, column = 1;
  while (start < source.length) {
    const match = scan.exec(source);
    if (!match) fail({ line, column }, "TOKEN", "Unexpected character.");
    const raw = match[0];
    const first = raw[0];
    if (first === "\r" || first === "\n") {
      line++;
      column = 1;
    } else {
      if (first !== " " && first !== "\t" && !raw.startsWith("//")) {
        const token = { raw, start, end: scan.lastIndex, line, column, type: "symbol" };
        if (/[A-Za-z]/.test(first)) {
          token.type = "word";
          if (raw.length > 40) fail(token, "NAME", "Identifier exceeds 40 characters.");
        } else if (/[0-9]/.test(first)) {
          token.type = "number";
          const digits = /^[0-9]+(?:\.[0-9]+)?/.exec(raw)[0];
          const suffix = raw.slice(digits.length);
          if (suffix && !Object.hasOwn(UNITS, suffix)) {
            fail(token, "NUMBER", "Invalid decimal literal or unit suffix.");
          }
          const [kind, scale] = suffix ? UNITS[suffix] : ["scalar", 1];
          const value = Number(digits) * scale;
          if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(digits))) {
            fail(token, "NUMBER", "Literal outside finite numeric range.");
          }
          token.quantity = { kind, value };
        } else if (first === "#") {
          token.type = "color";
          if (!/^#[0-9a-fA-F]{6}$/.test(raw)) fail(token, "COLOR", "Expected six hex digits after #.");
        }
        if (tokens.length >= 16384) fail(token, "LIMIT", "More than 16384 tokens.");
        tokens.push(token);
      }
      column += raw.length;
    }
    start = scan.lastIndex;
  }
  tokens.push({ type: "end", raw: "", start, end: start, line, column });
  return tokens;
}

// Bind to declaration objects while parsing. Reusing a name in a sibling is safe.
class Scope {
  constructor(parent) {
    this.parent = parent;
    this.dialect = parent?.dialect ?? "0.2";
    this.names = new Map();
  }

  find(name) {
    for (let scope = this; scope; scope = scope.parent) {
      if (scope.names.has(name)) return scope.names.get(name);
    }
  }

  visible(extended) {
    const names = [...Object.keys(MATH_FUNCTIONS), ...(extended ? Object.keys(MATH_FUNCTIONS_05) : [])];
    for (let scope = this; scope; scope = scope.parent) {
      for (const [name, { type }] of scope.names) if (["value", "argument", "function"].includes(type)) names.push(name);
    }
    return names;
  }

  bind(token, type, index) {
    const name = token.raw;
    // A label is never called, so a part may be named floor or round.
    const label = type === "object" && Object.hasOwn(MATH_FUNCTIONS_05, name);
    if (!label && reservedIn(this.dialect, name)) fail(token, "NAME", "Reserved name " + name + ".");
    if (this.find(name)) fail(token, "NAME", "Duplicate or shadowed name " + name + ".");
    const binding = { name, type, index };
    this.names.set(name, binding);
    return binding;
  }
}

function budget(steps = 0, calls = 0, parts = 0) {
  return { steps, calls, parts };
}

// Expression costs are exact. A block uses the minimum possible iteration
// count until each dynamic repeat bound is available.
function charge(token, total, cost, times = 1) {
  total.steps += cost.steps * times;
  total.calls += cost.calls * times;
  total.parts += cost.parts * times;
  if (total.steps > caps.steps) fail(token, "LIMIT", "More than " + caps.steps + " evaluation steps.");
  if (total.calls > caps.calls) fail(token, "LIMIT", "More than " + caps.calls + " function calls.");
  if (total.parts > caps.parts) fail(token, "LIMIT", "More than " + caps.parts + " parts.", caps === STANDARD ? "Dialect 0.6 allows up to " + LARGE.parts + " parts." : undefined);
}

function shapeKinds(token, count, dialect) {
  const name = token.raw;
  if (name === "assetPart" && since(dialect, "0.3")) { if (count !== 1 && count !== 3) fail(token, "ARITY", "assetPart expects 1 or 3 arguments."); return count === 1 ? ["scalar"] : ["scalar", "scalar", "angle"]; }
  if (name === "pipe" && since(dialect, "0.6")) {
    const points = (count - 4) / 3;
    if (!Number.isInteger(points) || points < 2 || points > 40) fail(token, "ARITY", "pipe expects 4 arguments followed by 2 to 40 points.", usage(name));
    return ["length", "length", "length", "scalar", ...Array(count - 4).fill("length")];
  }
  const added = since(dialect, "0.5") && Object.hasOwn(SHAPES_05, name);
  if (!added && !Object.hasOwn(SHAPES, name)) fail(token, "SHAPE", "Unknown operation " + name + ".",
    nearest(name, [...Object.keys(SHAPES), ...(since(dialect, "0.5") ? Object.keys(SHAPES_05) : []), ...(since(dialect, "0.6") ? ["pipe"] : [])]));
  const signature = added ? SHAPES_05[name] : SHAPES[name];
  if (signature) {
    if (count !== signature.length) fail(token, "ARITY", name + " expects " + signature.length + " arguments.", usage(name));
    return signature;
  }
  const pairs = (count - 1) / 2;
  const [min, max] = name === "extrude" ? [3, 128] : [2, 64];
  if (!Number.isInteger(pairs) || pairs < min || pairs > max) {
    fail(token, "ARITY", name + " expects one argument followed by " + min + " to " + max + " pairs.", usage(name));
  }
  const kinds = Array(count).fill("length");
  if (name === "lathe") kinds[0] = "scalar";
  return kinds;
}

class Parser {
  constructor(source) {
    this.source = source;
    this.tokens = lex(source);
    this.position = 0;
    this.nodes = 0;
  }

  get next() { return this.tokens[this.position]; }

  accept(raw) {
    if (this.next.raw === raw) return this.tokens[this.position++];
  }

  expect(raw) {
    return this.accept(raw) ?? fail(this.next, "SYNTAX", "Expected '" + raw + "'.", syntaxHint(raw, this.next, this.tokens[this.position - 1]));
  }

  take(type) {
    if (this.next.type !== type) fail(this.next, "SYNTAX", "Expected " + type + ".");
    return this.tokens[this.position++];
  }

  node(token) {
    if (++this.nodes > 8192) fail(token, "LIMIT", "More than 8192 syntax nodes.");
  }

  parse() {
    // "geo64" is the former name of the language; old files stay valid.
    if (this.next.raw === "geo64") this.position++;
    else this.expect("solidtext");
    const version = this.next;
    if (!DIALECTS.includes(version.raw)) fail(version, "SYNTAX", "Expected supported profile 0.2, 0.3, 0.4, 0.5 or 0.6.");
    caps = since(version.raw, "0.6") ? LARGE : STANDARD;
    this.position++;
    this.dialect = version.raw;
    this.expect(";");
    if (["param", "let", "fn", "component", "part", "group", "repeat", "instance", "if"].includes(this.next.raw)) {
      fail(this.next, "SYNTAX", "Expected 'scene'. Move '" + this.next.raw + "' inside scene Name { ... }.");
    }
    this.expect("scene");
    const scope = new Scope();
    scope.dialect = this.dialect;
    const token = this.take("word");
    const scene = scope.bind(token, "object").name;
    const body = this.block(scope, 0);
    this.take("end");
    return { scene, body, token };
  }

  block(scope, depth) {
    if (depth > 32) fail(this.next, "LIMIT", "More than 32 nested blocks.");
    this.node(this.expect("{"));
    const statements = [];
    const cost = budget();
    while (!this.accept("}")) {
      const stmt = this.statement(scope, depth);
      const { token, type, transforms, args, expression, body, colorExpression } = stmt;
      const local = budget(1, type === "instance" ? 1 : 0, type === "part" ? 1 : 0);
      if (expression) charge(token, local, expression.cost);
      if (colorExpression) charge(token, local, colorExpression.cost);
      for (const arg of args ?? []) charge(token, local, arg.cost);
      for (const arg of stmt.material ?? []) charge(token, local, arg.cost);
      for (const arg of stmt.glow ?? []) charge(token, local, arg.cost);
      for (const arg of stmt.density ?? []) charge(token, local, arg.cost);
      for (const arg of stmt.edge?.args ?? []) charge(token, local, arg.cost);
      for (const drill of stmt.drills ?? []) {
        if (drill.count) charge(token, local, drill.count.cost);
        drill.cost = budget(1);
        for (const arg of drill.args) charge(token, drill.cost, arg.cost);
        // A dynamic count is charged again at expansion, before its loop.
        drill.paid = drill.count?.type === "literal" ? holeCount(drill.count, drill.count.quantity) : 1;
        charge(token, local, drill.cost, drill.paid);
      }
      for (const vector of Object.values(transforms ?? {})) {
        for (const component of vector) charge(token, local, component.cost);
      }
      stmt.local = local;
      charge(token, cost, local);
      if (type === "repeat") {
        const count = expression.type === "literal" ? repeatCount(expression, expression.quantity) : 1;
        charge(token, cost, budget(count));
        charge(token, cost, body.cost, count);
      } else if (type === "group") {
        charge(token, cost, body.cost);
      } else if (type === "instance") {
        charge(token, cost, stmt.component.body.cost);
      }
      statements.push(stmt);
    }
    return { statements, cost };
  }

  statement(scope, depth) {
    const token = this.next;
    const type = token.raw;
    const extended = (since(this.dialect, "0.3") && ["component", "instance"].includes(type)) ||
      (since(this.dialect, "0.5") && type === "if");
    if (!extended && !["param", "fn", "let", "group", "repeat", "part"].includes(type)) {
      fail(token, "SYNTAX", "Expected a statement or closing brace.");
    }
    this.node(this.take("word"));
    if (depth && (type === "param" || type === "fn" || type === "component")) {
      fail(token, "SCOPE", type + " is only allowed at scene level.");
    }
    const name = this.take("word");
    if (type === "param" || type === "let") {
      const binding = scope.bind(name, "pending");
      this.expect("=");
      let expression, range;
      if (type === "param") {
        const start = this.next.start;
        let literal = this.boolean(), quantity = literal?.quantity;
        if (!literal) {
          const sign = this.accept("-") ?? this.accept("+");
          literal = this.take("number");
          const { value, kind } = literal.quantity;
          quantity = { kind, value: sign?.raw === "-" && value ? -value : value };
        }
        const end = literal.end;
        expression = this.makeExpr("literal", literal, [], { quantity });
        range = { raw: this.source.slice(start, end), start, end };
      } else {
        expression = this.expression(scope);
      }
      this.expect(";");
      binding.type = "value";
      return { token, type, binding, expression, range };
    }

    const child = new Scope(scope);
    if (type === "component") {
      const component = scope.bind(name, "pending");
      component.parameters = [];
      this.expect("(");
      if (!this.accept(")")) {
        do {
          if (component.parameters.length >= 32) fail(this.next, "LIMIT", "Component accepts at most 32 parameters.");
          component.parameters.push(child.bind(this.take("word"), "value"));
        } while (this.accept(","));
        this.expect(")");
      }
      component.body = this.block(child, depth + 1);
      component.type = "component";
      return { token, type };
    }
    if (type === "fn") {
      const fn = scope.bind(name, "pending");
      this.expect("(");
      fn.arity = 0;
      if (!this.accept(")")) {
        do {
          child.bind(this.take("word"), "argument", fn.arity++);
        } while (this.accept(","));
        this.expect(")");
      }
      this.expect("=");
      fn.body = this.expression(child);
      this.expect(";");
      fn.type = "function";
      return { token, type };
    }

    const label = scope.bind(name, "object").name;
    if (type === "instance") {
      this.expect("=");
      const target = this.take("word");
      const component = scope.find(target.raw);
      if (!component || component.type === "pending") fail(target, "NAME", "Unknown, forward or recursive component " + target.raw + ".");
      if (component.type !== "component") fail(target, "TYPE", target.raw + " is not a component.");
      const args = this.args(scope);
      if (args.length !== component.parameters.length) fail(target, "ARITY", target.raw + " expects " + component.parameters.length + " arguments.");
      const transforms = this.transforms(scope);
      this.expect(";");
      return { token, type, label, component, args, transforms };
    }
    if (type === "repeat") {
      this.expect("(");
      const binding = child.bind(this.take("word"), "value");
      this.expect(",");
      const expression = this.expression(scope);
      this.expect(")");
      const body = this.block(child, depth + 1);
      return { token, type, label, binding, expression, body };
    }

    if (type === "if") {
      this.expect("(");
      const expression = this.expression(scope);
      this.expect(")");
      const body = this.block(child, depth + 1);
      const otherwise = this.accept("else") ? this.block(new Scope(scope), depth + 1) : null;
      return { token, type, label, expression, body, otherwise };
    }

    if (type === "group") {
      const transforms = this.transforms(scope);
      const body = this.block(child, depth + 1);
      return { token, type, label, transforms, body };
    }

    this.expect("=");
    const op = this.take("word");
    const args = this.args(scope);
    const kinds = shapeKinds(op, args.length, this.dialect);
    const drills = this.drills(scope, op);
    const edge = this.edge(scope, op, drills);
    this.expect("color");
    const colorExpression = since(this.dialect, "0.3") ? this.expression(scope) : null;
    const color = colorExpression ? null : this.take("color").raw;
    let material = null;
    const surface = since(this.dialect, "0.4") && this.accept("material");
    if (surface) {
      material = this.args(scope);
      const layered = since(this.dialect, "0.6") && material.length === 3;
      if (material.length !== 2 && !layered) fail(surface, "ARITY", "material expects metalness and roughness.", usage("material"));
    }
    let glow = null;
    const light = since(this.dialect, "0.6") && this.accept("glow");
    if (light) {
      glow = this.args(scope);
      if (glow.length !== 1) fail(light, "ARITY", "glow expects 1 argument.", usage("glow"));
    }
    let density = null;
    const weight = since(this.dialect, "0.6") && this.accept("density");
    if (weight) {
      density = this.args(scope);
      if (density.length !== 1) fail(weight, "ARITY", "density expects 1 argument.", usage("density"));
    }
    const transforms = this.transforms(scope);
    this.expect(";");
    return { token, type, label, op: op.raw, args, kinds, drills, edge, material, glow, density, color, colorExpression, transforms };
  }

  // hole(radius, x, z, segments) or holes(index, count)(radius, x, z, segments).
  drills(scope, op) {
    if (!since(this.dialect, "0.4")) return null;
    const result = [];
    while (this.next.raw === "hole" || this.next.raw === "holes") {
      const token = this.take("word");
      if (!PERFORATED.includes(op.raw)) fail(token, "SHAPE", "Holes require " + PERFORATED.join(", ") + ".");
      if (result.length >= MAX_HOLES) fail(token, "LIMIT", "More than " + MAX_HOLES + " hole clauses.");
      this.node(token);
      const drill = { token, binding: null, count: null };
      let inner = scope;
      if (token.raw === "holes") {
        this.expect("(");
        inner = new Scope(scope);
        drill.binding = inner.bind(this.take("word"), "value");
        this.expect(",");
        drill.count = this.expression(scope);
        this.expect(")");
      }
      drill.args = this.args(inner);
      if (drill.args.length !== 4) fail(token, "ARITY", token.raw + " expects radius, x, z and segments.", usage(token.raw));
      result.push(drill);
    }
    return result.length ? result : null;
  }

  // chamfer(size) or fillet(size, steps), instead of holes.
  edge(scope, op, drills) {
    if (!since(this.dialect, "0.5") || !Object.hasOwn(EDGES, this.next.raw)) return null;
    const token = this.take("word");
    const kinds = EDGES[token.raw];
    if (!EDGED.includes(op.raw)) fail(token, "SHAPE", token.raw + " requires " + EDGED.join(" or ") + ".");
    if (drills) fail(token, "SHAPE", token.raw + " cannot be combined with holes.");
    const args = this.args(scope);
    if (args.length !== kinds.length) fail(token, "ARITY", token.raw + " expects " + kinds.length + " arguments.", usage(token.raw));
    if (this.next.raw === "hole" || this.next.raw === "holes") fail(this.next, "SHAPE", token.raw + " cannot be combined with holes.");
    return { args, kinds };
  }

  boolean() {
    if (!since(this.dialect, "0.5") || (this.next.raw !== "true" && this.next.raw !== "false")) return;
    const token = this.take("word");
    return { ...token, quantity: { kind: "bool", value: token.raw === "true" } };
  }

  transforms(scope) {
    const result = {};
    for (const field of ["at", "rotate", "spin"]) {
      const clause = this.accept(field);
      if (!clause) continue;
      result[field] = this.args(scope);
      if (result[field].length !== 3) fail(clause, "ARITY", field + " expects three arguments.", usage(field));
    }
    return result;
  }

  args(scope, depth = 1) {
    this.expect("(");
    const args = [];
    if (!this.accept(")")) {
      do {
        args.push(this.expression(scope, depth));
      } while (this.accept(","));
      this.expect(")");
    }
    return args;
  }

  makeExpr(type, token, children, fields = {}) {
    this.node(token);
    const body = fields.fn?.body;
    const cost = budget(1, type === "call" ? 1 : 0);
    let height = 1, frames = 0, evalDepth = 1;
    for (const child of children) {
      height = Math.max(height, child.height + 1);
      frames = Math.max(frames, child.frames);
      evalDepth = Math.max(evalDepth, child.evalDepth + 1);
      charge(token, cost, child.cost);
    }
    if (type === "call") {
      frames = 1 + Math.max(frames, body?.frames ?? 0);
      if (body) {
        evalDepth = Math.max(evalDepth, body.evalDepth + 1);
        charge(token, cost, body.cost);
      }
    }
    if (height > 64) fail(token, "LIMIT", "Expression tree exceeds depth 64.");
    if (frames > 32) fail(token, "LIMIT", "Function call depth exceeds 32.");
    if (evalDepth > 256) fail(token, "LIMIT", "Expanded expression depth exceeds 256.");
    return { type, token, children, cost, height, frames, evalDepth, ...fields };
  }

  expression(scope, depth = 1, minimum = 0) {
    const token = this.next;
    if (depth > 64) fail(token, "LIMIT", "Expression nesting exceeds 64.");
    let left;
    const extended = since(this.dialect, "0.5");
    const literal = this.boolean();
    if (literal) {
      left = this.makeExpr("literal", token, [], { quantity: literal.quantity });
    } else if (extended && this.accept("not")) {
      if (minimum > NOT) fail(token, "SYNTAX", "Parenthesize 'not' here.");
      left = this.makeExpr("not", token, [this.expression(scope, depth + 1, NOT)]);
    } else if (extended && this.accept("if")) {
      const args = this.args(scope, depth + 1);
      if (args.length !== 3) fail(token, "ARITY", "if expects a condition and two values.");
      left = this.makeExpr("if", token, args);
    } else if (this.accept("-")) {
      left = this.makeExpr("negative", token, [this.expression(scope, depth + 1, UNARY)]);
    } else if (this.accept("(")) {
      left = this.expression(scope, depth + 1);
      this.expect(")");
    } else if (token.type === "number") {
      left = this.makeExpr("literal", this.take("number"), [], { quantity: token.quantity });
    } else if (token.type === "color" && since(this.dialect, "0.3")) {
      this.take("color");
      left = this.makeExpr("literal", token, [], { quantity: { kind: "color", value: token.raw } });
    } else if (this.accept("pi")) {
      left = this.makeExpr("literal", token, [], { quantity: { kind: "scalar", value: MATH_PI } });
    } else {
      const name = this.take("word").raw;
      const math = Object.hasOwn(MATH_FUNCTIONS, name) ? MATH_FUNCTIONS[name] : undefined;
      const builtin = extended && Object.hasOwn(MATH_FUNCTIONS_05, name) ? MATH_FUNCTIONS_05[name] : undefined;
      const binding = scope.find(name);
      if (!binding && !math && !builtin) fail(token, "NAME", "Unknown or forward reference " + name + ".",
        nearest(name, scope.visible(extended)));
      if (binding?.type === "pending") fail(token, "NAME", "Recursive definition of " + name + ".");
      if (math || builtin || binding.type === "function") {
        const args = this.args(scope, depth + 1);
        const arity = math ? 1 : builtin ? builtin.arity : binding.arity;
        if (args.length !== arity) fail(token, "ARITY", name + " expects " + arity + " arguments.");
        left = this.makeExpr("call", token, args, { fn: binding, math, builtin });
      } else {
        if (binding.type === "object" || binding.type === "component") fail(token, "TYPE", name + " is not numeric.");
        left = this.makeExpr("value", token, [], { binding });
      }
    }
    const operators = extended ? OPERATORS : OPERATORS_04;
    let compared = false;
    while (true) {
      const op = this.next;
      const precedence = operators.get(op.raw) ?? -1;
      if (precedence < minimum) return left;
      const comparison = COMPARISONS.includes(op.raw);
      if (comparison && compared) fail(op, "SYNTAX", "Comparisons cannot be chained.");
      compared = comparison;
      this.position++;
      const right = this.expression(scope, depth + 1, precedence + 1);
      const type = comparison ? "compare" : op.raw === "and" || op.raw === "or" ? "logic" : "binary";
      left = this.makeExpr(type, op, [left, right]);
    }
  }
}

function requireKind(expr, quantity, kind) {
  if (quantity.kind !== kind) {
    fail(expr.token, "TYPE", "Expected " + kind + ", received " + quantity.kind + ".", kindHint(kind, quantity.kind));
  }
  return quantity.value;
}

function repeatCount(expr, quantity) {
  const value = requireKind(expr, quantity, "scalar");
  if (!Number.isInteger(value) || value < 1 || value > 256) {
    fail(expr.token, "COUNT", "Repeat count must be an integer from 1 to 256.");
  }
  return value;
}

function holeCount(expr, quantity) {
  const value = requireKind(expr, quantity, "scalar");
  if (!Number.isInteger(value) || value < 1 || value > MAX_HOLES) {
    fail(expr.token, "COUNT", "Hole count must be an integer from 1 to " + MAX_HOLES + ".");
  }
  return value;
}

function drillHoles(stmt, values, spent) {
  const result = [];
  for (const { token, binding, count, args, cost, paid } of stmt.drills) {
    const n = count ? holeCount(count, evaluate(count, values)) : 1;
    if (result.length + n > MAX_HOLES) fail(token, "LIMIT", "More than " + MAX_HOLES + " holes in one part.");
    charge(token, spent, cost, n - paid);
    for (let i = 0; i < n; i++) {
      if (binding) values.set(binding, { kind: "scalar", value: i });
      result.push(args.map((arg, k) => requireKind(arg, evaluate(arg, values), k === 3 ? "scalar" : "length")));
    }
  }
  return result;
}

function surface(args, values) {
  return args.map(arg => {
    const value = requireKind(arg, evaluate(arg, values), "scalar");
    if (value < 0 || value > 1) fail(arg.token, "RANGE", "Metalness, roughness, opacity and glow range from 0 to 1.");
    return value;
  });
}

function quantity(token, kind, value) {
  if (!Number.isFinite(value)) fail(token, "NUMBER", "Non-finite arithmetic result.");
  return { kind, value: value === 0 ? 0 : value };
}

function binary(token, a, b) {
  if (a.kind === "color" || b.kind === "color") fail(token, "TYPE", "Colors do not support arithmetic.");
  if (a.kind === "bool" || b.kind === "bool") fail(token, "TYPE", "Booleans do not support arithmetic.");
  switch (token.raw) {
    case "+":
    case "-":
      if (a.kind !== b.kind) fail(token, "TYPE", "Addition and subtraction require matching units.");
      return quantity(token, a.kind, token.raw === "+" ? a.value + b.value : a.value - b.value);
    case "*":
      if (a.kind !== "scalar" && b.kind !== "scalar") fail(token, "TYPE", "One factor must be scalar.");
      return quantity(token, a.kind === "scalar" ? b.kind : a.kind, a.value * b.value);
    case "/":
      if (b.value === 0) fail(token, "ZERO", "Division by zero.");
      if (b.kind !== "scalar" && a.kind !== b.kind) fail(token, "TYPE", "Incompatible dimensions for division.");
      return quantity(token, b.kind === "scalar" ? a.kind : "scalar", a.value / b.value);
  }
}

function compare(token, a, b) {
  const op = token.raw;
  if (a.kind !== b.kind) fail(token, "TYPE", "Comparison requires matching kinds.");
  let x = a.value, y = b.value;
  if (op === "==" || op === "!=") {
    if (a.kind === "color") { x = x.toLowerCase(); y = y.toLowerCase(); }
    return { kind: "bool", value: (x === y) === (op === "==") };
  }
  if (a.kind === "color" || a.kind === "bool") fail(token, "TYPE", "Only numeric kinds can be ordered.");
  return { kind: "bool", value: op === "<" ? x < y : op === "<=" ? x <= y : op === ">" ? x > y : x >= y };
}

function callBuiltin(expr, args) {
  const { token, children, builtin } = expr;
  const kind = args[0].kind;
  if (!builtin.kinds.includes(kind)) fail(children[0].token, "TYPE", token.raw + " does not accept " + kind + ".");
  const operands = args.map((arg, i) => requireKind(children[i], arg, kind));
  if (token.raw === "mod" && operands[1] === 0) fail(token, "ZERO", "Modulo by zero.");
  return quantity(token, builtin.output ?? kind, builtin.apply(...operands));
}

function evaluate(expr, values, inputs) {
  const { token, children, binding } = expr;
  switch (expr.type) {
    case "literal": return expr.quantity;
    case "value": return binding.type === "argument" ? inputs[binding.index] : values.get(binding);
    case "negative": {
      const operand = evaluate(children[0], values, inputs);
      if (operand.kind === "color") fail(token, "TYPE", "Colors cannot be negated.");
      if (operand.kind === "bool") fail(token, "TYPE", "Booleans cannot be negated; use not.");
      return quantity(token, operand.kind, -operand.value);
    }
    case "binary":
      return binary(token, evaluate(children[0], values, inputs), evaluate(children[1], values, inputs));
    case "compare":
      return compare(token, evaluate(children[0], values, inputs), evaluate(children[1], values, inputs));
    case "not":
      return { kind: "bool", value: !requireKind(children[0], evaluate(children[0], values, inputs), "bool") };
    case "logic": {
      const truth = child => requireKind(child, evaluate(child, values, inputs), "bool");
      const first = truth(children[0]);
      return { kind: "bool", value: first === (token.raw === "or") ? first : truth(children[1]) };
    }
    case "if": {
      const chosen = requireKind(children[0], evaluate(children[0], values, inputs), "bool") ? 1 : 2;
      return evaluate(children[chosen], values, inputs);
    }
    case "call": {
      const args = children.map(child => evaluate(child, values, inputs));
      if (expr.builtin) return callBuiltin(expr, args);
      if (expr.math) {
        const x = requireKind(children[0], args[0], expr.math.input);
        if (token.raw === "sqrt" && x < 0) fail(token, "NUMBER", "Negative square root.");
        return quantity(token, "scalar", expr.math.apply(x));
      }
      return evaluate(expr.fn.body, values, args);
    }
  }
}

function transform(clauses, values) {
  const result = { at: [0, 0, 0], rotate: [0, 0, 0], spin: [0, 0, 0] };
  for (const [field, vector] of Object.entries(clauses)) {
    result[field] = vector.map(expr => {
      const value = requireKind(expr, evaluate(expr, values), field === "at" ? "length" : "angle");
      if (field === "at" && Math.abs(value) > 100000) {
        fail(expr.token, "RANGE", "Translation exceeds ±100000 mm.");
      }
      return value;
    });
  }
  return result;
}

// A slot is written only by its own declaration or loop. Each read is bound
// lexically, and all function arguments are passed by value in a fresh array.
function expand(program) {
  const params = [], parts = [];
  const values = new Map();
  const spent = budget();
  function visit(body, path, stack, depth = 0) {
    if (depth > 32) fail(program.token, "LIMIT", "Expanded component/block depth exceeds 32.");
    for (const stmt of body.statements) {
      const { token, type, binding, expression } = stmt;
      charge(token, spent, stmt.local);
      if (type === "fn" || type === "component") continue;
      if (type === "let" || type === "param") {
        const value = evaluate(expression, values);
        values.set(binding, value);
        if (type === "param") params.push({ name: binding.name, ...value, ...stmt.range });
        continue;
      }
      const id = path + "/" + stmt.label;
      if (type === "repeat") {
        const count = repeatCount(expression, evaluate(expression, values));
        // Pay even for empty iterations. Check the remaining work before entering.
        charge(token, spent, budget(count));
        charge(token, { ...spent }, stmt.body.cost, count);
        for (let i = 0; i < count; ++i) {
          values.set(binding, { kind: "scalar", value: i });
          visit(stmt.body, id + "[" + i + "]", stack, depth + 1);
        }
        continue;
      }
      if (type === "if") {
        const chosen = requireKind(expression, evaluate(expression, values), "bool") ? stmt.body : stmt.otherwise;
        if (chosen) {
          // Only the chosen block is paid for. Check it fits before entering.
          charge(token, { ...spent }, chosen.cost);
          visit(chosen, id, stack, depth + 1);
        }
        continue;
      }
      const local = transform(stmt.transforms, values);
      if (type === "group") {
        visit(stmt.body, id, [...stack, local], depth + 1);
        continue;
      }
      if (type === "instance") {
        const inputs = stmt.args.map(arg => evaluate(arg, values));
        charge(token, { ...spent }, stmt.component.body.cost);
        for (let i = 0; i < inputs.length; i++) values.set(stmt.component.parameters[i], inputs[i]);
        visit(stmt.component.body, id, [...stack, local], depth + 1);
        continue;
      }
      const args = stmt.args.map((arg, i) => requireKind(arg, evaluate(arg, values), stmt.kinds[i]));
      if (stmt.op === "assetPart" && args.length === 1) args.push(0, 0);
      const transforms = stack.map(t => ({ at: [...t.at], rotate: [...t.rotate], spin: [...t.spin] }));
      transforms.push(local);
      const color = stmt.colorExpression ? requireKind(stmt.colorExpression, evaluate(stmt.colorExpression, values), "color") : stmt.color;
      const part = { id, op: stmt.op, args, color, transforms, line: token.line, column: token.column };
      if (stmt.drills) part.holes = drillHoles(stmt, values, spent);
      if (stmt.edge) {
        const [size, steps = 1] = stmt.edge.args.map((arg, i) => requireKind(arg, evaluate(arg, values), stmt.edge.kinds[i]));
        part.edge = [size, steps];
      }
      if (stmt.material) part.material = surface(stmt.material, values);
      if (stmt.glow) [part.glow] = surface(stmt.glow, values);
      if (stmt.density) {
        const [arg] = stmt.density;
        part.density = requireKind(arg, evaluate(arg, values), "scalar");
        if (!(part.density > 0 && part.density <= 25000)) fail(arg.token, "RANGE", "Density is in kg/m3, above 0 and at most 25000.", "Steel is about 7850, aluminium 2700, oak 700.");
      }
      parts.push(part);
    }
  }
  visit(program.body, program.scene, []);
  if (!parts.length) fail(program.token, "EMPTY", "Scene must produce at least one part.");
  const plan = { version: 2, scene: program.scene, params, parts };
  if (caps === LARGE) plan.scale = "large";
  return plan;
}

export function compile(source) {
  caps = STANDARD;
  return expand(new Parser(source).parse());
}
