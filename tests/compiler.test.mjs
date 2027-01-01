import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../reference/compiler/compiler.mjs";

const source = body => "solidtext 0.2; scene Probe { " + body + " }";
const sample = "part tile = box(1mm, 2mm, 3mm) color #abC098;";
const plan = body => compile(source(body));

function rejects(input, code, line, column) {
  assert.throws(() => compile(input), error => {
    assert.ok(error instanceof SyntaxError);
    assert.ok(error.message.length);
    assert.ok(Number.isInteger(error.line) && error.line > 0);
    assert.ok(Number.isInteger(error.column) && error.column > 0);
    assert.equal(error.code, code, error.message);
    if (line !== undefined) assert.equal(error.line, line);
    if (column !== undefined) assert.equal(error.column, column);
    return true;
  });
}

test("K1/2 contains canonical numbers, exclusive UTF-16 ranges and part locations", () => {
  const input = [
    "solidtext 0.2; // č 😃", "scene Plan {", "  param pitch = -1.25cm;",
    "  param phase = +1rad;", "  param count = 2;",
    "  part leaf = box(-pitch, 1m, count*2mm) color #Fa012C;", "}"
  ].join("\r\n");
  const params = [["pitch", "length", -12.5, "-1.25cm"], ["phase", "angle", 180 / Math.PI, "+1rad"], ["count", "scalar", 2, "2"]]
    .map(([name, kind, value, raw]) => {
      const start = input.indexOf(raw, input.indexOf("param " + name));
      return { name, kind, value, raw, start, end: start + raw.length };
    });
  assert.deepEqual(compile(input), {
    version: 2, scene: "Plan", params,
    parts: [{
      id: "Plan/leaf", op: "box", args: [12.5, 1000, 4], color: "#Fa012C",
      transforms: [{ at: [0, 0, 0], rotate: [0, 0, 0], spin: [0, 0, 0] }],
      line: 6, column: 3
    }]
  });
  for (const p of params) assert.equal(input.slice(p.start, p.end), p.raw);
});

test("parameter sign and intervening layout form one replaceable source range", () => {
  const input = source("param u = - // shift\n 2cm; " + sample);
  const [p] = compile(input).params;
  assert.equal(p.raw, "- // shift\n 2cm");
  assert.equal(p.value, -20);
  assert.equal(compile(input.slice(0, p.start) + "3cm" + input.slice(p.end)).params[0].value, 30);
});

test("generic function, stable paths, repeated indices and independent recompilation", () => {
  const make = n => compile("solidtext 0.2; scene Novum { param count = " + n +
    "; fn side(j) = (j+1)*2mm; repeat array(j,count) { part brick = box(side(j),2mm,3mm) color #124abc at(j*10mm,0mm,0mm); } }");
  const a = make(3), b = make(4);
  assert.deepEqual(a.parts, b.parts.slice(0, 3));
  assert.deepEqual(b.parts.map(p => p.args[0]), [2, 4, 6, 8]);
  assert.deepEqual(b.parts.map(p => p.transforms[0].at[0]), [0, 10, 20, 30]);
  assert.deepEqual(b.parts.map(p => p.id), [0, 1, 2, 3].map(i => "Novum/array[" + i + "]/brick"));
  assert.throws(() => make(0), { code: "COUNT" });
  assert.deepEqual(a, make(3));
});

test("groups contribute ordered, independently owned transforms, repeats contribute IDs", () => {
  const result = plan(`
    group west at(-100m,0mm,100000mm) spin(0deg,90deg,0deg) {
      repeat row(j,2) {
        let xj = j * 1cm;
        group joint rotate(0deg,0deg,-9deg) {
          part tip = tube(2mm,1mm,5mm,4) color #ddFFee at(xj,-0mm,0mm);
        }
      }
    }
    group east { let xj = 4; part tip = cylinder(1mm,2mm,xj) color #010203; }
  `);
  const [a,b,c] = result.parts;
  assert.equal(a.id, "Probe/west/row[0]/joint/tip");
  assert.equal(c.id, "Probe/east/tip");
  assert.deepEqual(b.transforms, [
    { at: [-100000, 0, 100000], rotate: [0,0,0], spin: [0,90,0] },
    { at: [0,0,0], rotate: [0,0,-9], spin: [0,0,0] },
    { at: [10,0,0], rotate: [0,0,0], spin: [0,0,0] }
  ]);
  a.transforms[0].at[0] = 1234;
  assert.equal(b.transforms[0].at[0], -100000);
});

test("lexical earlier bindings, eager function arguments, precedence and dimensions", () => {
  const result = plan(`
    let gap = 1cm / 2;
    fn offset(i,base) = gap * i + base;
    fn twice(z) = z + z;
    fn unit() = 1mm;
    let amount = 18/3/2 + 2*3 - (-2 - -1);
    part tip = box(offset(twice(2), offset(1,unit())), twice(twice(unit())),
      amount * (1cm / 2mm) * unit()) color #000000
      at(sin(90deg)*1mm,cos(0rad)*1mm,sqrt(16)*1mm)
      rotate(twice(2deg),pi*1rad,90deg*(1deg/2deg));
  `);
  assert.deepEqual(result.parts[0].args, [26, 4, 50]);
  assert.deepEqual(result.parts[0].transforms[0], {
    at: [1,1,4], rotate: [4,180,45], spin: [0,0,0]
  });
});

test("all primitive and asset signatures, including maximum profiles", () => {
  const shapes = [
    "box(1mm,2mm,3mm)", "cylinder(1mm,2mm,6)", "tube(2mm,1mm,1mm,3)",
    "extrude(1mm" + ",1mm,-1mm".repeat(128) + ")",
    "lathe(3" + ",1mm,-1mm".repeat(64) + ")",
    "loft(6,2mm,1mm,2mm,3deg,8)", "asset(-0.1,2rad)"
  ];
  const result = plan(shapes.map((s,i) => "part item" + i + "=" + s + " color #123456;").join("\n"));
  assert.deepEqual(result.parts.map(p => p.op), ["box","cylinder","tube","extrude","lathe","loft","asset"]);
  assert.deepEqual(result.parts.map(p => p.args.length), [3,3,4,257,129,6,2]);
  assert.equal(result.parts[6].args[1], 2 * 180 / Math.PI);
});

test("reject invalid dimensions, counts of arguments and unknown operations", () => {
  const rejectShape = (op, code) => rejects(source("part v=" + op + " color #112233;"), code);
  for (const op of [
    "box(1mm,2mm)", "tube()", "cylinder(1mm,2mm,4,5)", "asset(1)", "loft(4,5mm,6mm,7mm,8deg)",
    "extrude(1mm,1mm,2mm,3mm,4mm)", "extrude(1mm" + ",1mm,2mm".repeat(129) + ")",
    "lathe(4,1mm,2mm,3mm)", "lathe(4" + ",1mm,2mm".repeat(65) + ")"
  ]) rejectShape(op, "ARITY");
  for (const op of [
    "box(0,1mm,2mm)", "cylinder(1mm,2mm,4deg)", "tube(2mm,1mm,1mm,4mm)",
    "asset(1mm,0deg)", "asset(1,0)", "loft(4,5mm,6mm,7mm,8mm,2)",
    "extrude(1mm,1mm,2mm,3mm,4mm,5mm,6)", "lathe(4mm,1mm,2mm,3mm,4mm)"
  ]) rejectShape(op, "TYPE");
  for (const op of ["unknown()", "constructor()", "toString()"]) rejectShape(op, "SHAPE");
});

test("arithmetic failures have a source location and never leak non-finite numbers", () => {
  for (const expr of ["1mm+1deg","1-2deg","1mm*2mm","2deg*1mm","1/1mm","2deg/1mm","sqrt(2mm)","sin(1)","cos(1mm)"]) {
    rejects(source("let u=" + expr + ";" + sample), "TYPE");
  }
  for (const expr of ["1/0", "1mm/(-0mm)", "1deg/(1-1)"]) {
    rejects(source("let u=" + expr + ";" + sample), "ZERO");
  }
  for (const expr of ["sqrt(-1)", "9".repeat(309), "1" + "0".repeat(307) + "m",
      "1" + "0".repeat(308) + "*2", "0." + "0".repeat(400) + "1"]) {
    rejects(source("let u=" + expr + ";" + sample), "NUMBER");
  }
  rejects("solidtext 0.2;\r\nscene Loc {\r    let x = 1 / 0;\n" + sample + "}", "ZERO", 3, 15);
});

test("header, lexical limits, exact color, decimal grammar and strict end of input", () => {
  for (const value of [null, 1, {}, "\uD800"]) rejects(value, "SOURCE");
  for (const hdr of ["", "solidtext 0.1;", "solidtext 0.20;", "Solidtext 0.2;", "solidtext 0.2"]) {
    rejects(hdr + " scene S { " + sample + " }", "SYNTAX");
  }
  assert.equal(plan("let " + "x".repeat(40) + "=1;" + sample).parts.length, 1);
  rejects(source("let " + "x".repeat(41) + "=1;" + sample), "NAME");
  rejects(source("let _a=1;" + sample), "TOKEN");
  rejects(source("let ž=1;" + sample), "TOKEN");
  rejects(source(sample) + " x", "SYNTAX");
  for (const bad of ["1e2", "1e-3", "1E+2mm", "2cm3", "1MM", "1_2", "0x10", "2rad_", "3toString"]) {
    rejects(source("let a=" + bad + ";" + sample), "NUMBER");
  }
  for (const bad of [".5", "1.", "2..3", "1.2.3mm"]) rejects(source("let a=" + bad + ";" + sample), "TOKEN");
  for (const bad of ["#", "#FFF", "#0000000", "#123456at", "#12ZZ34"]) {
    rejects(source(sample.replace("#abC098",bad)), "COLOR");
  }
  rejects(source(sample.replace("color #abC098","")), "SYNTAX");
  rejects(source(sample.replace("#abC098","red")), "SYNTAX");
});

test("reserved words, duplicate names, ancestor visibility and scope isolation", () => {
  for (const name of [
    "solidtext", "scene", "param", "let", "fn", "repeat", "group", "part", "at", "rotate", "spin", "color",
    "pi", "sin", "cos", "sqrt", "mm", "cm", "m", "deg", "rad", "box", "tube", "cylinder", "extrude", "lathe", "loft", "asset"
  ]) rejects(source("let " + name + "=1;" + sample), "NAME");
  for (const body of [
    "let Probe=1;", "let a=2; let a=3;", "fn f(a,a)=a;", "fn f(f)=f;",
    "param w=1; fn f(w)=w;", "let u=1; group g { let u=2; }",
    "let k=1; repeat q(k,2){}", "group q{group q{}}", "repeat q(i,1){let i=4;}",
    "group q{} group q{}", "group tile{}", "repeat q(i,1){} let q=1;", sample,
    "group a { let b=1; } let c=b;", "repeat a(i,1){} let b=i;", "fn f(a)=a; let b=a;",
    "let n=n;", "fn f(x)=f(x);", "fn f()=g();fn g()=f();", "fn f()=later; let later=3;",
    "fn unused()=globalThis;", "let n=ambient();", "repeat q(i,i){}"
  ]) rejects(source(body + sample), "NAME");
  for (const body of ["group a{param b=1;}", "repeat q(i,1){fn f()=1;}"]) {
    rejects(source(body + sample), "SCOPE");
  }
  rejects(source("group q{} let b=q;" + sample), "TYPE");
  rejects(source("fn f(x)=x; let b=f();" + sample), "ARITY");
  rejects(source("fn unused(x)=cos(x,1);" + sample), "ARITY");
  rejects(source("fn f(x)=x+2mm; let b=f(1);" + sample), "TYPE");
  assert.equal(plan("let constructor=1; let toString=constructor;" + sample).parts.length, 1);
});

test("malformed blocks, invalid param expressions and empty plans are rejected", () => {
  for (const bad of [
    "group a {", "group a;", "group a {};", "fn f(a,)=a;", "fn f(a){}",
    "repeat a(i,1) ;", "repeat a(1){}", "repeat a(i,1){let b=3}",
    "param x=1+2;", "param x=(1);", "param x=pi;", "param x=--2;", "param x=1 mm;",
    "let v=2(3);", "let a=+1;", "let a=sin;", "}"
  ]) rejects(source(bad + sample), "SYNTAX");
  for (const empty of ["", "let a=2;", "repeat a(i,2){}", "group g{}"]) rejects(source(empty), "EMPTY");
});

test("transform order, arity, types and coordinate limits", () => {
  const withTransform = s => source(sample.slice(0,-1) + " " + s + ";");
  const at = "at(0mm,0mm,0mm)";
  const rotate = "rotate(0deg,0deg,0deg)";
  const spin = "spin(0deg,0deg,0deg)";
  for (const invalid of [at+at, rotate+rotate, spin+spin, rotate+at, spin+rotate]) {
    rejects(withTransform(invalid), "SYNTAX");
  }
  rejects(withTransform("rotate(1deg,2deg)"), "ARITY");
  rejects(withTransform("spin(0,0,0)"), "TYPE");
  rejects(withTransform("at(0deg,0mm,0mm)"), "TYPE");
  rejects(withTransform("at(-100.001m,0mm,0mm)"), "RANGE");
  rejects(source("group g at(0mm,100001mm,0mm){" + sample + "}"), "RANGE");
});

test("source byte budget, token budget, node budget and independent parsing depth guards", () => {
  const base = source(sample) + "//";
  const limit = base + " ".repeat(32768 - base.length - 2) + "č";
  assert.equal(compile(limit).parts.length, 1);
  rejects(limit + " ", "LIMIT");
  rejects("+".repeat(16385), "LIMIT");
  const sequence = Array.from({ length: 66 }, (_, i) => "let v" + i + "=" + "1+".repeat(62) + "1;").join("");
  rejects(source(sequence + sample), "LIMIT");
  const accepted = ["-".repeat(63)+"1", "(".repeat(63)+"1"+")".repeat(63), "1+".repeat(63)+"1"];
  for (const expr of accepted) assert.equal(plan("let u="+expr+";"+sample).parts.length, 1);
  for (const expr of ["-".repeat(64)+"1", "(".repeat(64)+"1"+")".repeat(64), "1+".repeat(64)+"1"]) {
    rejects(source("let u="+expr+";"+sample), "LIMIT");
  }
  const nested = n => source(Array.from({ length:n }, (_,i) => "group a"+i+"{").join("") + sample + "}".repeat(n));
  assert.equal(compile(nested(32)).parts[0].transforms.length, 33);
  rejects(nested(33), "LIMIT");
});

test("call tree limits apply before invocation, including uncalled definitions", () => {
  const chain = n => "fn f0(a)=a;" + Array.from({length:n}, (_,i) => "fn f"+(i+1)+"(a)=f"+i+"(a);").join("");
  assert.equal(plan(chain(31) + "let b=f31(2);" + sample).parts.length, 1);
  rejects(source(chain(32)+"let b=f32(2);"+sample), "LIMIT");
  rejects(source(chain(33)+sample), "LIMIT");
  rejects(source("let u="+"sqrt(".repeat(33)+"1"+")".repeat(33)+";"+sample), "LIMIT");
  const tree = n => "fn f0()=1;" + Array.from({length:n}, (_,i) =>
    "fn f"+(i+1)+"()=f"+i+"()+f"+i+"();").join("");
  assert.equal(plan(tree(14)+"let b=f14();"+sample).parts.length, 1);
  rejects(source(tree(15)+sample), "LIMIT");
  const deep = chain(0) + Array.from({length:5}, (_,i) =>
    "fn f"+(i+1)+"(a)="+"-".repeat(55)+"f"+i+"(a);").join("");
  rejects(source(deep+sample), "LIMIT");
});

test("repeat counts, static and dynamic part budgets, local values varying by iteration", () => {
  for (const n of [0, -1, 1.5, 257]) rejects(source("repeat row(j,"+n+"){"+sample+"}"), "COUNT");
  rejects(source("repeat row(j,3mm){"+sample+"}"), "TYPE");
  rejects(source("repeat row(j,2){repeat col(k,1-j){"+sample+"}}"), "COUNT");
  const packed = "repeat row(j,256){repeat col(k,2){"+sample+"}}";
  assert.equal(plan(packed).parts.length, 512);
  rejects(source(packed+sample), "LIMIT");
  rejects(source("let n=256; repeat row(j,n){repeat col(k,3){"+sample+"}}"), "LIMIT");
  const varying = plan("repeat row(j,2){let count=j+1;repeat col(k,count){"+sample+"}}");
  assert.deepEqual(varying.parts.map(p=>p.id), [
    "Probe/row[0]/col[0]/tile", "Probe/row[1]/col[0]/tile", "Probe/row[1]/col[1]/tile"
  ]);
});

test("empty iteration work is bounded at 100000 steps, including dynamic bounds", () => {
  const input = n => source(
    "param count=256; repeat a(i,count){repeat b(j,count){}}" +
    "repeat c(i,129){repeat d(j,256){}} repeat e(i,256){} repeat f(i," + n + "){}" + sample);
  assert.equal(compile(input(15)).parts.length, 1);
  rejects(input(16), "LIMIT");
  rejects(source("repeat a(i,256){repeat b(j,256){repeat c(k,256){}}}"), "LIMIT");
  rejects(source("param q=256;repeat a(i,q){repeat b(j,q){repeat c(k,q){}}}" + sample), "LIMIT");
});
