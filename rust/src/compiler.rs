//! Text to plan: words, syntax, kinds, work limits and expansion.
use crate::error::{Error, Result};
use crate::hints;
use std::f64::consts::PI;
use std::rc::Rc;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Scalar,
    Length,
    Angle,
    Color,
    Bool,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Scalar => "scalar",
            Kind::Length => "length",
            Kind::Angle => "angle",
            Kind::Color => "color",
            Kind::Bool => "bool",
        }
    }
}

/// A value: millimetres, degrees, a plain number, 0 or 1 for a bool, or a color text.
#[derive(Debug, Clone, PartialEq)]
pub struct Quantity {
    pub kind: Kind,
    pub number: f64,
    pub color: Option<Rc<str>>,
}

impl Quantity {
    fn new(kind: Kind, number: f64) -> Self {
        Quantity { kind, number, color: None }
    }
    fn truth(value: bool) -> Self {
        Quantity::new(Kind::Bool, f64::from(u8::from(value)))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenType {
    Symbol,
    Word,
    Number,
    Color,
    End,
}

#[derive(Debug, Clone)]
pub struct Token {
    pub raw: Rc<str>,
    pub start: usize,
    pub end: usize,
    pub line: u32,
    pub column: u32,
    pub kind: TokenType,
    quantity: Option<Quantity>,
}

impl Token {
    fn fail<T>(&self, code: &'static str, message: impl Into<String>) -> Result<T> {
        Err(self.error(code, message))
    }
    fn hinted<T>(&self, code: &'static str, message: impl Into<String>, hint: Option<impl Into<String>>) -> Result<T> {
        Err(self.error(code, message).hint(hint))
    }
    fn error(&self, code: &'static str, message: impl Into<String>) -> Error {
        Error::new(code, message).at(self.line, self.column)
    }
}

fn unit(suffix: &str) -> Option<(Kind, f64)> {
    Some(match suffix {
        "" => (Kind::Scalar, 1.0),
        "mm" => (Kind::Length, 1.0),
        "cm" => (Kind::Length, 10.0),
        "m" => (Kind::Length, 1000.0),
        "deg" => (Kind::Angle, 1.0),
        "rad" => (Kind::Angle, 180.0 / PI),
        _ => return None,
    })
}

use Kind::{Angle, Length, Scalar};
const SHAPES: [&str; 7] = ["box", "cylinder", "tube", "extrude", "lathe", "loft", "asset"];
const SHAPES_05: [&str; 2] = ["sphere", "cone"];
const SHAPES_07: [&str; 4] = ["revolve", "thread", "spring", "knurl"];
const SOLIDS: [&str; 3] = ["cut", "union", "intersect"];
const CROSS: [&str; 4] = ["holeX", "holeZ", "holesX", "holesZ"];
fn signature(name: &str) -> Option<&'static [Kind]> {
    Some(match name {
        "box" => &[Length, Length, Length],
        "cylinder" => &[Length, Length, Scalar],
        "tube" | "cone" => &[Length, Length, Length, Scalar],
        "loft" => &[Scalar, Length, Length, Length, Angle, Scalar],
        "asset" => &[Scalar, Angle],
        "sphere" => &[Length, Scalar],
        "thread" => &[Length, Length, Length, Scalar],
        "spring" => &[Length, Length, Length, Scalar, Scalar],
        "knurl" => &[Length, Length, Length],
        _ => return None,
    })
}
fn edge_kinds(name: &str) -> Option<&'static [Kind]> {
    match name {
        "chamfer" => Some(&[Length]),
        "fillet" => Some(&[Length, Scalar]),
        _ => None,
    }
}

const MATH: [&str; 3] = ["sin", "cos", "sqrt"];
const MATH_05: [&str; 9] = ["min", "max", "mod", "abs", "floor", "ceil", "round", "atan2", "tan"];
const COMPARISONS: [&str; 6] = ["<", "<=", ">", ">=", "==", "!="];
const RESERVED: [&str; 19] = [
    "solidtext",
    "scene",
    "param",
    "let",
    "fn",
    "part",
    "group",
    "repeat",
    "at",
    "rotate",
    "spin",
    "color",
    "pi",
    "mm",
    "cm",
    "m",
    "deg",
    "rad",
    "sin",
];
const NOT: i32 = 3;
const UNARY: i32 = 7;

fn precedence(op: &str, extended: bool) -> i32 {
    match op {
        "+" | "-" => 5,
        "*" | "/" => 6,
        "or" if extended => 1,
        "and" if extended => 2,
        _ if extended && COMPARISONS.contains(&op) => 4,
        _ => -1,
    }
}

/// Dialects 0.2 to 0.8. Each keeps every earlier source valid and only adds its own words.
type Dialect = u8;

fn reserved(dialect: Dialect, name: &str) -> bool {
    RESERVED.contains(&name)
        || MATH.contains(&name)
        || SHAPES.contains(&name)
        || (dialect >= 3 && ["component", "instance", "assetPart"].contains(&name))
        || (dialect >= 4 && ["hole", "holes", "material"].contains(&name))
        || (dialect >= 5
            && (["true", "false", "if", "else", "not", "and", "or", "chamfer", "fillet"].contains(&name)
                || SHAPES_05.contains(&name)
                || MATH_05.contains(&name)))
        || (dialect >= 6 && ["glow", "pipe", "density"].contains(&name))
        || (dialect >= 7 && (SOLIDS.contains(&name) || SHAPES_07.contains(&name) || CROSS.contains(&name)))
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Cost {
    steps: u64,
    calls: u64,
    parts: u64,
}
fn cost(steps: u64, calls: u64, parts: u64) -> Cost {
    Cost { steps, calls, parts }
}
const STANDARD: Cost = Cost { steps: 100_000, calls: 32_768, parts: 512 };
const LARGE: Cost = Cost { steps: 3_000_000, calls: 500_000, parts: 20_000 };
const MAX_HOLES: usize = 64;
const MAX_SOURCE: usize = 32_768;

/// Expression costs are exact. A block uses the smallest possible number of
/// repeats until each dynamic count is known.
fn charge(caps: &Cost, token: &Token, total: &mut Cost, c: Cost, times: u64) -> Result<()> {
    total.steps += c.steps * times;
    total.calls += c.calls * times;
    total.parts += c.parts * times;
    if total.steps > caps.steps {
        return token.fail("LIMIT", format!("More than {} evaluation steps.", caps.steps));
    }
    if total.calls > caps.calls {
        return token.fail("LIMIT", format!("More than {} function calls.", caps.calls));
    }
    if total.parts > caps.parts {
        let hint = (*caps == STANDARD).then(|| format!("Dialect 0.6 allows up to {} parts.", LARGE.parts));
        return token.hinted("LIMIT", format!("More than {} parts.", caps.parts), hint);
    }
    Ok(())
}

fn lex(source: &str) -> Result<Vec<Token>> {
    let bytes = source.as_bytes();
    let (mut at, mut line, mut column) = (0, 1u32, 1u32);
    let place = |line, column| Error::new("LIMIT", "").at(line, column);
    if bytes.len() > MAX_SOURCE {
        return Err(Error::new("LIMIT", format!("Source exceeds {MAX_SOURCE} UTF-8 bytes.")));
    }
    let mut tokens: Vec<Token> = Vec::new();
    let word = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
    let run = |from: usize, test: &dyn Fn(u8) -> bool| from + bytes[from..].iter().take_while(|b| test(**b)).count();
    while at < bytes.len() {
        let first = bytes[at];
        let next = bytes.get(at + 1).copied().unwrap_or(0);
        if first == b'\n' || first == b'\r' {
            at += if first == b'\r' && next == b'\n' { 2 } else { 1 };
            line += 1;
            column = 1;
            continue;
        }
        if first == b' ' || first == b'\t' {
            let end = run(at, &|b| b == b' ' || b == b'\t');
            column += (end - at) as u32;
            at = end;
            continue;
        }
        if first == b'/' && next == b'/' {
            // A comment runs to the end of the line, so only its length in the source matters.
            let end = run(at, &|b| b != b'\n' && b != b'\r');
            column += source[at..end].encode_utf16().count() as u32;
            at = end;
            continue;
        }
        let (end, kind) = if first.is_ascii_alphabetic() {
            (run(at, &word), TokenType::Word)
        } else if first.is_ascii_digit() {
            let mut end = run(at, &|b| b.is_ascii_digit());
            if bytes.get(end) == Some(&b'.') && bytes.get(end + 1).is_some_and(u8::is_ascii_digit) {
                end = run(end + 1, &|b| b.is_ascii_digit());
            }
            (run(end, &word), TokenType::Number)
        } else if first == b'#' {
            (run(at + 1, &word), TokenType::Color)
        } else if b"<>=!".contains(&first) && next == b'=' {
            (at + 2, TokenType::Symbol)
        } else if b"{}=(),;+-*/<>".contains(&first) {
            (at + 1, TokenType::Symbol)
        } else {
            return Err(Error { code: "TOKEN", message: "Unexpected character.".into(), ..place(line, column) });
        };
        let raw = &source[at..end];
        let mut token = Token { raw: raw.into(), start: at, end, line, column, kind, quantity: None };
        match kind {
            TokenType::Word if raw.len() > 40 => return token.fail("NAME", "Identifier exceeds 40 characters."),
            TokenType::Number => {
                let digits = raw.trim_end_matches(|c: char| c.is_ascii_alphabetic() || c == '_');
                // A suffix may itself contain digits; then it is not a unit.
                let plain = raw.len() - raw.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.').len();
                let digits = if plain < digits.len() { &raw[..plain] } else { digits };
                let Some((kind, scale)) = unit(&raw[digits.len()..]) else {
                    return token.hinted("NUMBER", "Invalid decimal literal or unit suffix.", hints::foreign_unit(&raw[digits.len()..]));
                };
                let value = digits.parse::<f64>().unwrap_or(f64::INFINITY) * scale;
                if !value.is_finite() || (value == 0.0 && digits.bytes().any(|b| (b'1'..=b'9').contains(&b))) {
                    return token.fail("NUMBER", "Literal outside finite numeric range.");
                }
                token.quantity = Some(Quantity::new(kind, value));
            }
            TokenType::Color if raw.len() != 7 || !raw[1..].bytes().all(|b| b.is_ascii_hexdigit()) => {
                return token.fail("COLOR", "Expected six hex digits after #.");
            }
            _ => {}
        }
        if tokens.len() >= 16_384 {
            return token.fail("LIMIT", "More than 16384 tokens.");
        }
        tokens.push(token);
        column += (end - at) as u32;
        at = end;
    }
    tokens.push(Token { raw: "".into(), start: at, end: at, line, column, kind: TokenType::End, quantity: None });
    Ok(tokens)
}

#[derive(Debug, Clone)]
enum Node {
    Literal(Quantity),
    Value(usize),
    Argument(usize),
    Negative,
    Not,
    If,
    Binary,
    Compare,
    Logic,
    Math,
    Builtin,
    Call(Rc<Expr>),
}

#[derive(Debug, Clone)]
struct Expr {
    node: Node,
    token: Token,
    children: Vec<Expr>,
    cost: Cost,
    height: u32,
    frames: u32,
    depth: u32,
}

#[derive(Debug, Clone)]
enum Role {
    Pending,
    Value,
    Argument(usize),
    Object,
    Function { arity: usize, body: Rc<Expr> },
    Component { parameters: Rc<Vec<usize>>, body: Rc<Block> },
}

#[derive(Debug)]
struct Binding {
    name: Rc<str>,
    role: Role,
}

struct Scope {
    parent: Option<usize>,
    names: Vec<usize>,
}

#[derive(Debug)]
struct Block {
    statements: Vec<Statement>,
    cost: Cost,
}

type Clauses = [Option<Vec<Expr>>; 3];

#[derive(Debug)]
struct Drill {
    token: Token,
    /// 0 for X, 1 for Y, 2 for Z.
    axis: usize,
    binding: Option<usize>,
    count: Option<Expr>,
    args: Vec<Expr>,
    cost: Cost,
    paid: u64,
}

/// fillet(radius, steps) or chamfer(size) after a point of a profile.
#[derive(Debug)]
struct CornerForm {
    token: Token,
    point: usize,
    args: Vec<Expr>,
    kinds: &'static [Kind],
}

#[derive(Debug)]
struct PartForm {
    op: Rc<str>,
    /// The block of cut, union or intersect.
    solids: Option<Block>,
    args: Vec<Expr>,
    kinds: Vec<Kind>,
    corners: Vec<CornerForm>,
    drills: Vec<Drill>,
    edge: Option<(Vec<Expr>, &'static [Kind])>,
    color: Rc<str>,
    color_expr: Option<Expr>,
    material: Option<Vec<Expr>>,
    glow: Option<Vec<Expr>>,
    density: Option<Vec<Expr>>,
    transforms: Clauses,
}

#[derive(Debug)]
enum Action {
    Define,
    Value { binding: usize, expr: Expr, literal: Option<(usize, usize)> },
    Repeat { label: Rc<str>, binding: usize, count: Expr, body: Block },
    If { label: Rc<str>, test: Expr, body: Block, otherwise: Option<Block> },
    Group { label: Rc<str>, transforms: Clauses, body: Block },
    Instance { label: Rc<str>, parameters: Rc<Vec<usize>>, body: Rc<Block>, args: Vec<Expr>, transforms: Clauses },
    Part { label: Rc<str>, form: Box<PartForm> },
}

#[derive(Debug)]
struct Statement {
    token: Token,
    action: Action,
    local: Cost,
}

struct Program {
    scene: Rc<str>,
    token: Token,
    body: Block,
    bindings: usize,
    names: Vec<Rc<str>>,
    caps: Cost,
}

struct Parser {
    tokens: Vec<Token>,
    at: usize,
    nodes: u32,
    dialect: Dialect,
    /// How many blocks of cut, union or intersect are open here.
    inside: u32,
    caps: Cost,
    scopes: Vec<Scope>,
    bindings: Vec<Binding>,
}

impl Parser {
    fn next(&self) -> &Token {
        &self.tokens[self.at]
    }
    fn is(&self, raw: &str) -> bool {
        &*self.next().raw == raw
    }
    fn accept(&mut self, raw: &str) -> Option<Token> {
        if !self.is(raw) {
            return None;
        }
        self.at += 1;
        Some(self.tokens[self.at - 1].clone())
    }
    fn expect(&mut self, raw: &str) -> Result<Token> {
        if let Some(token) = self.accept(raw) {
            return Ok(token);
        }
        let previous = self.at.checked_sub(1).map(|i| &self.tokens[i]);
        self.next().hinted("SYNTAX", format!("Expected '{raw}'."), hints::syntax(raw, self.next(), previous))
    }
    fn take(&mut self, kind: TokenType) -> Result<Token> {
        if self.next().kind != kind {
            let name = match kind {
                TokenType::Word => "word",
                TokenType::Number => "number",
                TokenType::Color => "color",
                TokenType::End => "end",
                TokenType::Symbol => "symbol",
            };
            return self.next().fail("SYNTAX", format!("Expected {name}."));
        }
        // The end stays in place, so there is always a next token.
        let token = self.next().clone();
        self.at += usize::from(kind != TokenType::End);
        Ok(token)
    }
    fn count_node(&mut self, token: &Token) -> Result<()> {
        self.nodes += 1;
        if self.nodes > 8192 {
            token.fail("LIMIT", "More than 8192 syntax nodes.")
        } else {
            Ok(())
        }
    }

    fn scope(&mut self, parent: Option<usize>) -> usize {
        self.scopes.push(Scope { parent, names: Vec::new() });
        self.scopes.len() - 1
    }
    fn find(&self, scope: usize, name: &str) -> Option<usize> {
        let mut at = Some(scope);
        while let Some(s) = at {
            if let Some(b) = self.scopes[s].names.iter().find(|b| &*self.bindings[**b].name == name) {
                return Some(*b);
            }
            at = self.scopes[s].parent;
        }
        None
    }
    fn visible(&self, scope: usize) -> Vec<&str> {
        let mut names: Vec<&str> = MATH.to_vec();
        if self.dialect >= 5 {
            names.extend(MATH_05);
        }
        let mut at = Some(scope);
        while let Some(s) = at {
            for b in &self.scopes[s].names {
                let binding = &self.bindings[*b];
                if matches!(binding.role, Role::Value | Role::Argument(_) | Role::Function { .. }) {
                    names.push(&binding.name);
                }
            }
            at = self.scopes[s].parent;
        }
        names
    }
    /// Bind to a declaration while parsing. Reusing a name in a sibling is safe.
    fn bind(&mut self, scope: usize, token: &Token, role: Role) -> Result<usize> {
        // A label is never called, so a part may be named floor or round.
        let label = matches!(role, Role::Object) && MATH_05.contains(&&*token.raw);
        if !label && reserved(self.dialect, &token.raw) {
            let hint = (self.dialect >= 7).then(|| format!("{0} is a word of the language. Use another name, for example {0}1.", token.raw));
            return token.hinted("NAME", format!("Reserved name {}.", token.raw), hint);
        }
        if self.find(scope, &token.raw).is_some() {
            return token.fail("NAME", format!("Duplicate or shadowed name {}.", token.raw));
        }
        self.bindings.push(Binding { name: token.raw.clone(), role });
        let id = self.bindings.len() - 1;
        self.scopes[scope].names.push(id);
        Ok(id)
    }

    fn parse(mut self) -> Result<Program> {
        // "geo64" is the former name of the language; old files stay valid.
        if self.accept("geo64").is_none() {
            self.expect("solidtext")?;
        }
        self.dialect = match &*self.next().raw {
            "0.2" => 2,
            "0.3" => 3,
            "0.4" => 4,
            "0.5" => 5,
            "0.6" => 6,
            "0.7" => 7,
            "0.8" => 8,
            _ => return self.next().fail("SYNTAX", "Expected supported profile 0.2, 0.3, 0.4, 0.5, 0.6, 0.7 or 0.8."),
        };
        if self.dialect >= 6 {
            self.caps = LARGE;
        }
        self.at += 1;
        self.expect(";")?;
        let early = ["param", "let", "fn", "component", "part", "group", "repeat", "instance", "if"];
        if early.contains(&&*self.next().raw) {
            return self.next().fail("SYNTAX", format!("Expected 'scene'. Move '{}' inside scene Name {{ ... }}.", self.next().raw));
        }
        self.expect("scene")?;
        let scope = self.scope(None);
        let token = self.take(TokenType::Word)?;
        self.bind(scope, &token, Role::Object)?;
        let body = self.block(scope, 0)?;
        self.take(TokenType::End)?;
        let names = self.bindings.iter().map(|b| b.name.clone()).collect();
        Ok(Program { scene: token.raw.clone(), token, body, bindings: self.bindings.len(), names, caps: self.caps })
    }

    fn block(&mut self, scope: usize, depth: u32) -> Result<Block> {
        if depth > 32 {
            return self.next().fail("LIMIT", "More than 32 nested blocks.");
        }
        let open = self.expect("{")?;
        self.count_node(&open)?;
        let (mut statements, mut total) = (Vec::new(), Cost::default());
        let caps = self.caps;
        while self.accept("}").is_none() {
            let (token, mut action) = self.statement(scope, depth)?;
            let t = &token;
            let mut local = cost(1, u64::from(matches!(action, Action::Instance { .. })), u64::from(matches!(action, Action::Part { .. })));
            let pay = |local: &mut Cost, list: &[Expr]| list.iter().try_for_each(|e| charge(&caps, t, local, e.cost, 1));
            let moves = |local: &mut Cost, clauses: &Clauses| clauses.iter().flatten().try_for_each(|v| pay(local, v));
            match &mut action {
                Action::Define => {}
                Action::Value { expr, .. } | Action::Repeat { count: expr, .. } | Action::If { test: expr, .. } => {
                    pay(&mut local, std::slice::from_ref(expr))?
                }
                Action::Group { transforms, .. } => moves(&mut local, transforms)?,
                Action::Instance { args, transforms, .. } => {
                    pay(&mut local, args)?;
                    moves(&mut local, transforms)?;
                }
                Action::Part { form, .. } => {
                    if let Some(e) = &form.color_expr {
                        pay(&mut local, std::slice::from_ref(e))?;
                    }
                    pay(&mut local, &form.args)?;
                    for corner in &form.corners {
                        pay(&mut local, &corner.args)?;
                    }
                    for list in [&form.material, &form.glow, &form.density].into_iter().flatten() {
                        pay(&mut local, list)?;
                    }
                    if let Some((args, _)) = &form.edge {
                        pay(&mut local, args)?;
                    }
                    for drill in &mut form.drills {
                        if let Some(count) = &drill.count {
                            pay(&mut local, std::slice::from_ref(count))?;
                        }
                        drill.cost = cost(1, 0, 0);
                        pay(&mut drill.cost, &drill.args)?;
                        // A dynamic count is charged again at expansion, before its loop.
                        drill.paid = match &drill.count {
                            Some(e @ Expr { node: Node::Literal(q), .. }) => hole_count(e, q)?,
                            _ => 1,
                        };
                        charge(&caps, t, &mut local, drill.cost, drill.paid)?;
                    }
                    moves(&mut local, &form.transforms)?;
                }
            }
            charge(&caps, t, &mut total, local, 1)?;
            match &action {
                Action::Repeat { count, body, .. } => {
                    let n = if let Node::Literal(q) = &count.node { repeat_count(count, q)? } else { 1 };
                    charge(&caps, t, &mut total, cost(n, 0, 0), 1)?;
                    charge(&caps, t, &mut total, body.cost, n)?;
                }
                Action::Group { body, .. } => charge(&caps, t, &mut total, body.cost, 1)?,
                Action::Instance { body, .. } => charge(&caps, t, &mut total, body.cost, 1)?,
                Action::Part { form, .. } => {
                    if let Some(body) = &form.solids {
                        charge(&caps, t, &mut total, body.cost, 1)?;
                    }
                }
                _ => {}
            }
            statements.push(Statement { token, action, local });
        }
        Ok(Block { statements, cost: total })
    }

    fn statement(&mut self, scope: usize, depth: u32) -> Result<(Token, Action)> {
        let token = self.next().clone();
        let kind = token.raw.clone();
        let extended = (self.dialect >= 3 && ["component", "instance"].contains(&&*kind)) || (self.dialect >= 5 && &*kind == "if");
        if self.dialect >= 7 && SOLIDS.contains(&&*kind) {
            return token.hinted("SYNTAX", "Expected a statement or closing brace.", hints::usage(&kind));
        }
        if !extended && !["param", "fn", "let", "group", "repeat", "part"].contains(&&*kind) {
            return token.fail("SYNTAX", "Expected a statement or closing brace.");
        }
        self.at += 1;
        self.count_node(&token)?;
        if depth > 0 && ["param", "fn", "component"].contains(&&*kind) {
            return token.fail("SCOPE", format!("{kind} is only allowed at scene level."));
        }
        let name = self.take(TokenType::Word)?;
        if &*kind == "param" || &*kind == "let" {
            let binding = self.bind(scope, &name, Role::Pending)?;
            self.expect("=")?;
            let (expr, literal) = if &*kind == "param" {
                let start = self.next().start;
                let (literal, quantity) = match self.boolean()? {
                    Some(found) => found,
                    None => {
                        let minus = self.accept("-").is_some();
                        if !minus {
                            self.accept("+");
                        }
                        let literal = self.take(TokenType::Number)?;
                        let mut q = literal.quantity.clone().expect("number");
                        if minus && q.number != 0.0 {
                            q.number = -q.number;
                        }
                        (literal, q)
                    }
                };
                let end = literal.end;
                (self.make(Node::Literal(quantity), literal, vec![])?, Some((start, end)))
            } else {
                (self.expression(scope, 1, 0)?, None)
            };
            self.expect(";")?;
            self.bindings[binding].role = Role::Value;
            return Ok((token, Action::Value { binding, expr, literal }));
        }

        let child = self.scope(Some(scope));
        if &*kind == "component" {
            let component = self.bind(scope, &name, Role::Pending)?;
            let mut parameters = Vec::new();
            self.expect("(")?;
            if self.accept(")").is_none() {
                loop {
                    if parameters.len() >= 32 {
                        return self.next().fail("LIMIT", "Component accepts at most 32 parameters.");
                    }
                    let word = self.take(TokenType::Word)?;
                    parameters.push(self.bind(child, &word, Role::Value)?);
                    if self.accept(",").is_none() {
                        break;
                    }
                }
                self.expect(")")?;
            }
            let body = Rc::new(self.block(child, depth + 1)?);
            self.bindings[component].role = Role::Component { parameters: Rc::new(parameters), body };
            return Ok((token, Action::Define));
        }
        if &*kind == "fn" {
            let function = self.bind(scope, &name, Role::Pending)?;
            self.expect("(")?;
            let mut arity = 0;
            if self.accept(")").is_none() {
                loop {
                    let word = self.take(TokenType::Word)?;
                    self.bind(child, &word, Role::Argument(arity))?;
                    arity += 1;
                    if self.accept(",").is_none() {
                        break;
                    }
                }
                self.expect(")")?;
            }
            self.expect("=")?;
            let body = Rc::new(self.expression(child, 1, 0)?);
            self.expect(";")?;
            self.bindings[function].role = Role::Function { arity, body };
            return Ok((token, Action::Define));
        }

        self.bind(scope, &name, Role::Object)?;
        let label = name.raw;
        match &*kind {
            "instance" => {
                self.expect("=")?;
                let target = self.take(TokenType::Word)?;
                let (parameters, body) = match self.find(scope, &target.raw).map(|b| &self.bindings[b].role) {
                    None | Some(Role::Pending) => return target.fail("NAME", format!("Unknown, forward or recursive component {}.", target.raw)),
                    Some(Role::Component { parameters, body }) => (parameters.clone(), body.clone()),
                    _ => return target.fail("TYPE", format!("{} is not a component.", target.raw)),
                };
                let args = self.args(scope, 1)?;
                if args.len() != parameters.len() {
                    return target.fail("ARITY", format!("{} expects {} arguments.", target.raw, parameters.len()));
                }
                let transforms = self.transforms(scope)?;
                self.expect(";")?;
                Ok((token, Action::Instance { label, parameters, body, args, transforms }))
            }
            "repeat" => {
                self.expect("(")?;
                let word = self.take(TokenType::Word)?;
                let binding = self.bind(child, &word, Role::Value)?;
                self.expect(",")?;
                let count = self.expression(scope, 1, 0)?;
                self.expect(")")?;
                let body = self.block(child, depth + 1)?;
                Ok((token, Action::Repeat { label, binding, count, body }))
            }
            "if" => {
                self.expect("(")?;
                let test = self.expression(scope, 1, 0)?;
                self.expect(")")?;
                let body = self.block(child, depth + 1)?;
                let otherwise = if self.accept("else").is_some() {
                    let other = self.scope(Some(scope));
                    Some(self.block(other, depth + 1)?)
                } else {
                    None
                };
                Ok((token, Action::If { label, test, body, otherwise }))
            }
            "group" => {
                let transforms = self.transforms(scope)?;
                let body = self.block(child, depth + 1)?;
                Ok((token, Action::Group { label, transforms, body }))
            }
            _ => Ok((token, Action::Part { label, form: Box::new(self.part(scope, depth)?) })),
        }
    }

    /// The block after cut, union or intersect. Solids inside need no color.
    fn solids(&mut self, scope: usize, depth: u32, op: &Token) -> Result<Block> {
        if !self.is("{") {
            return self.next().hinted("SYNTAX", "Expected '{'.", hints::usage(&op.raw));
        }
        let child = self.scope(Some(scope));
        self.inside += 1;
        let body = self.block(child, depth + 1)?;
        self.inside -= 1;
        Ok(body)
    }

    fn part(&mut self, scope: usize, depth: u32) -> Result<PartForm> {
        self.expect("=")?;
        let op = self.take(TokenType::Word)?;
        let (mut args, mut kinds, mut corners, mut solids) = (vec![], vec![], vec![], None);
        if self.dialect >= 7 && SOLIDS.contains(&&*op.raw) {
            solids = Some(self.solids(scope, depth, &op)?);
        } else {
            let foreign = hints::foreign_solid(&op.raw, self.dialect);
            if self.is("{") && foreign.is_some() {
                return op.hinted("SHAPE", format!("Unknown operation {}.", op.raw), foreign);
            }
            (args, corners) = self.profile(scope, &op)?;
            kinds = self.shape_kinds(&op, args.len())?;
        }
        let drills = self.drills(scope, &op)?;
        let edge = self.edge(scope, &op, !drills.is_empty())?;
        let bare = self.inside > 0 && !self.is("color");
        if !bare {
            self.expect("color")?;
        }
        let (color_expr, color) = if bare {
            (None, "".into())
        } else if self.dialect >= 3 {
            (Some(self.expression(scope, 1, 0)?), "".into())
        } else {
            (None, self.take(TokenType::Color)?.raw)
        };
        let layered = self.dialect >= 6;
        let mut clause = |name: &'static str, since: Dialect, message: &str, fits: &dyn Fn(usize) -> bool| -> Result<Option<Vec<Expr>>> {
            let Some(token) = (self.dialect >= since).then(|| self.accept(name)).flatten() else { return Ok(None) };
            let args = self.args(scope, 1)?;
            if !fits(args.len()) {
                return token.hinted("ARITY", message, hints::usage(name));
            }
            Ok(Some(args))
        };
        let material = clause("material", 4, "material expects metalness and roughness.", &|n| n == 2 || (n == 3 && layered))?;
        let glow = clause("glow", 6, "glow expects 1 argument.", &|n| n == 1)?;
        let density = clause("density", 6, "density expects 1 argument.", &|n| n == 1)?;
        let transforms = self.transforms(scope)?;
        self.expect(";")?;
        Ok(PartForm { op: op.raw, solids, args, kinds, corners, drills, edge, color, color_expr, material, glow, density, transforms })
    }

    /// Arguments of a shape. A point of extrude or revolve may be followed by fillet or chamfer.
    fn profile(&mut self, scope: usize, op: &Token) -> Result<(Vec<Expr>, Vec<CornerForm>)> {
        let lead = match &*op.raw {
            "extrude" => 1,
            "revolve" => 2,
            _ => 0,
        };
        if self.dialect < 7 || lead == 0 {
            return Ok((self.args(scope, 1)?, vec![]));
        }
        self.expect("(")?;
        let (mut args, mut corners) = (Vec::new(), Vec::new());
        loop {
            args.push(self.expression(scope, 1, 0)?);
            let whole = args.len() > lead && (args.len() - lead) % 2 == 0;
            if let (true, Some(kinds)) = (whole, edge_kinds(&self.next().raw)) {
                let token = self.take(TokenType::Word)?;
                let list = self.args(scope, 1)?;
                if list.is_empty() || list.len() > kinds.len() {
                    return token.hinted("ARITY", format!("{} expects {} arguments.", token.raw, kinds.len()), hints::usage(&token.raw));
                }
                corners.push(CornerForm { token, point: (args.len() - lead) / 2 - 1, args: list, kinds });
            }
            if self.accept(",").is_none() {
                break;
            }
        }
        self.expect(")")?;
        Ok((args, corners))
    }

    fn shape_kinds(&self, token: &Token, count: usize) -> Result<Vec<Kind>> {
        let name = &*token.raw;
        if name == "assetPart" && self.dialect >= 3 {
            return match count {
                1 => Ok(vec![Scalar]),
                3 => Ok(vec![Scalar, Scalar, Angle]),
                _ => token.fail("ARITY", "assetPart expects 1 or 3 arguments."),
            };
        }
        if name == "pipe" && self.dialect >= 6 {
            if !(10..=124).contains(&count) || (count - 4) % 3 != 0 {
                return token.hinted("ARITY", "pipe expects 4 arguments followed by 2 to 40 points.", hints::usage(name));
            }
            let mut kinds = vec![Length; count];
            kinds[3] = Scalar;
            return Ok(kinds);
        }
        let added = (self.dialect >= 5 && SHAPES_05.contains(&name)) || (self.dialect >= 7 && SHAPES_07.contains(&name));
        if !added && !SHAPES.contains(&name) {
            if let Some(hint) = hints::foreign_solid(name, self.dialect) {
                return token.hinted("SHAPE", format!("Unknown operation {name}."), Some(hint));
            }
            let known = SHAPES
                .iter()
                .chain(SHAPES_05.iter().filter(|_| self.dialect >= 5))
                .chain(["pipe"].iter().filter(|_| self.dialect >= 6))
                .chain(SHAPES_07.iter().filter(|_| self.dialect >= 7));
            return token.hinted(
                "SHAPE",
                format!("Unknown operation {name}."),
                hints::foreign_shape(name, known.clone().copied()).or_else(|| hints::nearest(name, known.copied())),
            );
        }
        if let Some(kinds) = signature(name) {
            if count != kinds.len() {
                return token.hinted("ARITY", format!("{name} expects {} arguments.", kinds.len()), hints::usage(name));
            }
            return Ok(kinds.to_vec());
        }
        if name == "revolve" {
            if count % 2 == 1 || !(8..=258).contains(&count) {
                return token.hinted("ARITY", "revolve expects segments and an angle, followed by 3 to 128 points.", hints::usage(name));
            }
            let mut kinds = vec![Length; count];
            (kinds[0], kinds[1]) = (Scalar, Angle);
            return Ok(kinds);
        }
        let (min, max) = if name == "extrude" { (3, 128) } else { (2, 64) };
        if count % 2 == 0 || count < 2 * min + 1 || count > 2 * max + 1 {
            return token.hinted("ARITY", format!("{name} expects one argument followed by {min} to {max} pairs."), hints::usage(name));
        }
        let mut kinds = vec![Length; count];
        if name == "lathe" {
            kinds[0] = Scalar;
        }
        Ok(kinds)
    }

    fn at_hole(&self) -> bool {
        (self.dialect >= 4 && (self.is("hole") || self.is("holes"))) || (self.dialect >= 7 && CROSS.contains(&&*self.next().raw))
    }

    /// hole(radius, x, z, segments) or holes(index, count)(radius, x, z, segments).
    fn drills(&mut self, scope: usize, op: &Token) -> Result<Vec<Drill>> {
        let mut result = Vec::new();
        while self.at_hole() {
            let token = self.take(TokenType::Word)?;
            let axis = if token.raw.ends_with('X') {
                0
            } else if token.raw.ends_with('Z') {
                2
            } else {
                1
            };
            if axis == 1 && !["box", "cylinder", "extrude"].contains(&&*op.raw) {
                let hint = (self.dialect >= 7).then(|| hints::usage("cut")).flatten();
                return token.hinted("SHAPE", "Holes require box, cylinder, extrude.", hint);
            }
            if op.raw.starts_with("asset") {
                return token.fail("SHAPE", "Holes cannot be made in an imported mesh.");
            }
            if result.len() >= MAX_HOLES {
                return token.fail("LIMIT", format!("More than {MAX_HOLES} hole clauses."));
            }
            self.count_node(&token)?;
            let (mut inner, mut binding, mut count) = (scope, None, None);
            if token.raw.starts_with("holes") {
                self.expect("(")?;
                inner = self.scope(Some(scope));
                let word = self.take(TokenType::Word)?;
                binding = Some(self.bind(inner, &word, Role::Value)?);
                self.expect(",")?;
                count = Some(self.expression(scope, 1, 0)?);
                self.expect(")")?;
            }
            let args = self.args(inner, 1)?;
            if args.len() != 4 {
                return token.hinted(
                    "ARITY",
                    format!("{} expects radius, {} and segments.", token.raw, ["y, z", "x, z", "x, y"][axis]),
                    hints::usage(&token.raw),
                );
            }
            result.push(Drill { token, axis, binding, count, args, cost: Cost::default(), paid: 1 });
        }
        Ok(result)
    }

    /// chamfer(size) or fillet(size, steps), instead of holes.
    fn edge(&mut self, scope: usize, op: &Token, drilled: bool) -> Result<Option<(Vec<Expr>, &'static [Kind])>> {
        let Some(kinds) = (self.dialect >= 5).then(|| edge_kinds(&self.next().raw)).flatten() else { return Ok(None) };
        let token = self.take(TokenType::Word)?;
        let joint = &*op.raw == "union" && &*token.raw == "fillet";
        if joint && self.dialect == 7 {
            let hint = Some("Write solidtext 0.8; in the first line to round the joints of a union.");
            return token.hinted("SHAPE", "fillet requires box or cylinder.", hint);
        }
        if !joint && !["box", "cylinder"].contains(&&*op.raw) {
            return token.fail("SHAPE", format!("{} requires box or cylinder.", token.raw));
        }
        if drilled {
            return token.fail("SHAPE", format!("{} cannot be combined with holes.", token.raw));
        }
        let args = self.args(scope, 1)?;
        if args.len() != kinds.len() {
            return token.hinted("ARITY", format!("{} expects {} arguments.", token.raw, kinds.len()), hints::usage(&token.raw));
        }
        if self.at_hole() {
            return self.next().fail("SHAPE", format!("{} cannot be combined with holes.", token.raw));
        }
        Ok(Some((args, kinds)))
    }

    fn boolean(&mut self) -> Result<Option<(Token, Quantity)>> {
        if self.dialect < 5 || !(self.is("true") || self.is("false")) {
            return Ok(None);
        }
        let token = self.take(TokenType::Word)?;
        let value = Quantity::truth(&*token.raw == "true");
        Ok(Some((token, value)))
    }

    fn transforms(&mut self, scope: usize) -> Result<Clauses> {
        let mut result: Clauses = [None, None, None];
        for (slot, field) in result.iter_mut().zip(["at", "rotate", "spin"]) {
            let Some(clause) = self.accept(field) else { continue };
            let args = self.args(scope, 1)?;
            if args.len() != 3 {
                return clause.hinted("ARITY", format!("{field} expects three arguments."), hints::usage(field));
            }
            *slot = Some(args);
        }
        Ok(result)
    }

    fn args(&mut self, scope: usize, depth: u32) -> Result<Vec<Expr>> {
        self.expect("(")?;
        let mut args = Vec::new();
        if self.accept(")").is_none() {
            loop {
                args.push(self.expression(scope, depth, 0)?);
                if self.accept(",").is_none() {
                    break;
                }
            }
            self.expect(")")?;
        }
        Ok(args)
    }

    fn make(&mut self, node: Node, token: Token, children: Vec<Expr>) -> Result<Expr> {
        self.count_node(&token)?;
        let caps = self.caps;
        let call = matches!(node, Node::Math | Node::Builtin | Node::Call(_));
        let mut total = cost(1, u64::from(call), 0);
        let (mut height, mut frames, mut depth) = (1, 0, 1);
        for child in &children {
            height = height.max(child.height + 1);
            frames = frames.max(child.frames);
            depth = depth.max(child.depth + 1);
            charge(&caps, &token, &mut total, child.cost, 1)?;
        }
        if call {
            let body = if let Node::Call(body) = &node { Some(body) } else { None };
            frames = 1 + frames.max(body.map_or(0, |b| b.frames));
            if let Some(body) = body {
                depth = depth.max(body.depth + 1);
                charge(&caps, &token, &mut total, body.cost, 1)?;
            }
        }
        if height > 64 {
            return token.fail("LIMIT", "Expression tree exceeds depth 64.");
        }
        if frames > 32 {
            return token.fail("LIMIT", "Function call depth exceeds 32.");
        }
        if depth > 256 {
            return token.fail("LIMIT", "Expanded expression depth exceeds 256.");
        }
        Ok(Expr { node, token, children, cost: total, height, frames, depth })
    }

    fn expression(&mut self, scope: usize, depth: u32, minimum: i32) -> Result<Expr> {
        let token = self.next().clone();
        if depth > 64 {
            return token.fail("LIMIT", "Expression nesting exceeds 64.");
        }
        let extended = self.dialect >= 5;
        let mut left = if let Some((token, value)) = self.boolean()? {
            self.make(Node::Literal(value), token, vec![])?
        } else if extended && self.accept("not").is_some() {
            if minimum > NOT {
                return token.fail("SYNTAX", "Parenthesize 'not' here.");
            }
            let operand = self.expression(scope, depth + 1, NOT)?;
            self.make(Node::Not, token, vec![operand])?
        } else if extended && self.accept("if").is_some() {
            let args = self.args(scope, depth + 1)?;
            if args.len() != 3 {
                return token.fail("ARITY", "if expects a condition and two values.");
            }
            self.make(Node::If, token, args)?
        } else if self.accept("-").is_some() {
            let operand = self.expression(scope, depth + 1, UNARY)?;
            self.make(Node::Negative, token, vec![operand])?
        } else if self.accept("(").is_some() {
            let inner = self.expression(scope, depth + 1, 0)?;
            self.expect(")")?;
            inner
        } else if token.kind == TokenType::Number {
            self.at += 1;
            let value = token.quantity.clone().expect("number");
            self.make(Node::Literal(value), token, vec![])?
        } else if token.kind == TokenType::Color && self.dialect >= 3 {
            self.at += 1;
            let value = Quantity { kind: Kind::Color, number: 0.0, color: Some(token.raw.clone()) };
            self.make(Node::Literal(value), token, vec![])?
        } else if self.accept("pi").is_some() {
            self.make(Node::Literal(Quantity::new(Scalar, PI)), token, vec![])?
        } else {
            let name = self.take(TokenType::Word)?.raw;
            let math = MATH.contains(&&*name);
            let builtin = extended && MATH_05.contains(&&*name);
            let binding = self.find(scope, &name);
            if binding.is_none() && !math && !builtin {
                let hint = hints::color_name(&name).or_else(|| hints::nearest(&name, self.visible(scope)));
                return token.hinted("NAME", format!("Unknown or forward reference {name}."), hint);
            }
            let role = binding.map(|b| self.bindings[b].role.clone());
            if matches!(role, Some(Role::Pending)) {
                return token.fail("NAME", format!("Recursive definition of {name}."));
            }
            let call = if math {
                Some((Node::Math, 1))
            } else if builtin {
                Some((Node::Builtin, if ["min", "max", "mod", "atan2"].contains(&&*name) { 2 } else { 1 }))
            } else if let Some(Role::Function { arity, body }) = &role {
                Some((Node::Call(body.clone()), *arity))
            } else {
                None
            };
            if let Some((node, arity)) = call {
                let args = self.args(scope, depth + 1)?;
                if args.len() != arity {
                    return token.fail("ARITY", format!("{name} expects {arity} arguments."));
                }
                self.make(node, token, args)?
            } else {
                let node = match role {
                    Some(Role::Argument(i)) => Node::Argument(i),
                    Some(Role::Value) => Node::Value(binding.expect("found")),
                    _ => return token.fail("TYPE", format!("{name} is not numeric.")),
                };
                self.make(node, token, vec![])?
            }
        };
        let mut compared = false;
        loop {
            let op = self.next().clone();
            let rank = precedence(&op.raw, extended);
            if rank < minimum {
                return Ok(left);
            }
            let comparison = COMPARISONS.contains(&&*op.raw);
            if comparison && compared {
                return op.fail("SYNTAX", "Comparisons cannot be chained.");
            }
            compared = comparison;
            self.at += 1;
            let right = self.expression(scope, depth + 1, rank + 1)?;
            let node = if comparison {
                Node::Compare
            } else if &*op.raw == "and" || &*op.raw == "or" {
                Node::Logic
            } else {
                Node::Binary
            };
            left = self.make(node, op, vec![left, right])?;
        }
    }
}

fn require(expr: &Expr, q: &Quantity, kind: Kind) -> Result<f64> {
    if q.kind != kind {
        let message = format!("Expected {}, received {}.", kind.name(), q.kind.name());
        return expr.token.hinted("TYPE", message, hints::kind(kind, q.kind));
    }
    Ok(q.number)
}

fn whole(expr: &Expr, q: &Quantity, max: u32, label: &str) -> Result<u64> {
    let value = require(expr, q, Scalar)?;
    if value.fract() != 0.0 || !(1.0..=f64::from(max)).contains(&value) {
        return expr.token.fail("COUNT", format!("{label} count must be an integer from 1 to {max}."));
    }
    Ok(value as u64)
}
fn repeat_count(expr: &Expr, q: &Quantity) -> Result<u64> {
    whole(expr, q, 256, "Repeat")
}
fn hole_count(expr: &Expr, q: &Quantity) -> Result<u64> {
    whole(expr, q, MAX_HOLES as u32, "Hole")
}

fn finite(token: &Token, kind: Kind, value: f64) -> Result<Quantity> {
    if !value.is_finite() {
        return token.fail("NUMBER", "Non-finite arithmetic result.");
    }
    Ok(Quantity::new(kind, if value == 0.0 { 0.0 } else { value }))
}

fn binary(token: &Token, a: &Quantity, b: &Quantity) -> Result<Quantity> {
    if a.kind == Kind::Color || b.kind == Kind::Color {
        return token.fail("TYPE", "Colors do not support arithmetic.");
    }
    if a.kind == Kind::Bool || b.kind == Kind::Bool {
        return token.fail("TYPE", "Booleans do not support arithmetic.");
    }
    match &*token.raw {
        "*" => {
            if a.kind != Scalar && b.kind != Scalar {
                return token.fail("TYPE", "One factor must be scalar.");
            }
            finite(token, if a.kind == Scalar { b.kind } else { a.kind }, a.number * b.number)
        }
        "/" => {
            if b.number == 0.0 {
                return token.fail("ZERO", "Division by zero.");
            }
            if b.kind != Scalar && a.kind != b.kind {
                return token.fail("TYPE", "Incompatible dimensions for division.");
            }
            finite(token, if b.kind == Scalar { a.kind } else { Scalar }, a.number / b.number)
        }
        op => {
            if a.kind != b.kind {
                return token.fail("TYPE", "Addition and subtraction require matching units.");
            }
            finite(token, a.kind, if op == "+" { a.number + b.number } else { a.number - b.number })
        }
    }
}

fn compare(token: &Token, a: &Quantity, b: &Quantity) -> Result<Quantity> {
    if a.kind != b.kind {
        return token.fail("TYPE", "Comparison requires matching kinds.");
    }
    let op = &*token.raw;
    if op == "==" || op == "!=" {
        let same = match (&a.color, &b.color) {
            (Some(x), Some(y)) => x.eq_ignore_ascii_case(y),
            _ => a.number == b.number,
        };
        return Ok(Quantity::truth(same == (op == "==")));
    }
    if a.kind == Kind::Color || a.kind == Kind::Bool {
        return token.fail("TYPE", "Only numeric kinds can be ordered.");
    }
    let (x, y) = (a.number, b.number);
    Ok(Quantity::truth(match op {
        "<" => x < y,
        "<=" => x <= y,
        ">" => x > y,
        _ => x >= y,
    }))
}

fn radians(degrees: f64) -> f64 {
    degrees * (PI / 180.0)
}

fn builtin(expr: &Expr, args: &[Quantity]) -> Result<Quantity> {
    let token = &expr.token;
    let name = &*token.raw;
    let kind = args[0].kind;
    let accepted: &[Kind] = match name {
        "floor" | "ceil" | "round" => &[Scalar],
        "atan2" => &[Scalar, Length],
        "tan" => &[Angle],
        _ => &[Scalar, Length, Angle],
    };
    if !accepted.contains(&kind) {
        return expr.children[0].token.fail("TYPE", format!("{name} does not accept {}.", kind.name()));
    }
    let mut v = [0.0; 2];
    for (i, arg) in args.iter().enumerate() {
        v[i] = require(&expr.children[i], arg, kind)?;
    }
    let [a, b] = v;
    if name == "mod" && b == 0.0 {
        return token.fail("ZERO", "Modulo by zero.");
    }
    let (kind, value) = match name {
        "min" => (kind, a.min(b)),
        "max" => (kind, a.max(b)),
        // Floored: the result has the sign of b.
        "mod" => {
            let r = a % b;
            (kind, if r != 0.0 && (r < 0.0) != (b < 0.0) { r + b } else { r })
        }
        "abs" => (kind, a.abs()),
        "floor" => (kind, a.floor()),
        "ceil" => (kind, a.ceil()),
        "round" => (kind, crate::num::round(a)),
        "atan2" => (Angle, libm::atan2(a, b) * (180.0 / PI)),
        _ => (Scalar, libm::tan(radians(a))),
    };
    finite(token, kind, value)
}

type Values = Vec<Option<Quantity>>;

fn evaluate(expr: &Expr, values: &Values, inputs: &[Quantity]) -> Result<Quantity> {
    let Expr { token, children, .. } = expr;
    let child = |i: usize| evaluate(&children[i], values, inputs);
    let truth = |i: usize| -> Result<bool> { Ok(require(&children[i], &child(i)?, Kind::Bool)? != 0.0) };
    match &expr.node {
        Node::Literal(q) => Ok(q.clone()),
        Node::Value(b) => Ok(values[*b].clone().expect("declared before use")),
        Node::Argument(i) => Ok(inputs[*i].clone()),
        Node::Negative => {
            let operand = child(0)?;
            match operand.kind {
                Kind::Color => token.fail("TYPE", "Colors cannot be negated."),
                Kind::Bool => token.fail("TYPE", "Booleans cannot be negated; use not."),
                kind => finite(token, kind, -operand.number),
            }
        }
        Node::Binary => binary(token, &child(0)?, &child(1)?),
        Node::Compare => compare(token, &child(0)?, &child(1)?),
        Node::Not => Ok(Quantity::truth(!truth(0)?)),
        Node::Logic => {
            let first = truth(0)?;
            Ok(Quantity::truth(if first == (&*token.raw == "or") { first } else { truth(1)? }))
        }
        Node::If => child(if truth(0)? { 1 } else { 2 }),
        Node::Math | Node::Builtin | Node::Call(_) => {
            let args = children.iter().map(|c| evaluate(c, values, inputs)).collect::<Result<Vec<_>>>()?;
            match &expr.node {
                Node::Builtin => builtin(expr, &args),
                Node::Call(body) => evaluate(body, values, &args),
                _ => {
                    let name = &*token.raw;
                    let x = require(&children[0], &args[0], if name == "sqrt" { Scalar } else { Angle })?;
                    if name == "sqrt" && x < 0.0 {
                        return token.fail("NUMBER", "Negative square root.");
                    }
                    finite(
                        token,
                        Scalar,
                        match name {
                            "sin" => libm::sin(radians(x)),
                            "cos" => libm::cos(radians(x)),
                            _ => x.sqrt(),
                        },
                    )
                }
            }
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Transform {
    pub at: [f64; 3],
    pub rotate: [f64; 3],
    pub spin: [f64; 3],
}

#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub id: String,
    pub op: Rc<str>,
    pub args: Vec<f64>,
    pub color: Rc<str>,
    pub transforms: Vec<Transform>,
    pub line: u32,
    pub column: u32,
    pub holes: Option<Vec<[f64; 4]>>,
    /// Holes along X (0) or Z (2).
    pub cross_holes: Option<Vec<(usize, [f64; 4])>>,
    /// For cut, union and intersect: the solids of each statement in the block.
    pub solids: Option<Vec<Vec<Part>>>,
    pub edge: Option<[f64; 2]>,
    /// Metalness, roughness and, when given, opacity.
    pub material: Option<Vec<f64>>,
    pub glow: Option<f64>,
    pub density: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Param {
    pub name: Rc<str>,
    pub value: Quantity,
    pub raw: String,
    /// Byte range of the value in the source.
    pub start: usize,
    pub end: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    pub scene: Rc<str>,
    pub params: Vec<Param>,
    pub parts: Vec<Part>,
    /// Dialect 0.6 scenes have larger limits, because repeated shapes are cheap to draw.
    pub large: bool,
}

struct Expander<'a> {
    program: &'a Program,
    source: &'a str,
    values: Values,
    spent: Cost,
    params: Vec<Param>,
    parts: Vec<Part>,
}

impl<'a> Expander<'a> {
    fn value(&self, expr: &Expr, kind: Kind) -> Result<f64> {
        require(expr, &evaluate(expr, &self.values, &[])?, kind)
    }

    fn transform(&self, clauses: &Clauses) -> Result<Transform> {
        let mut t = Transform::default();
        for (i, clause) in clauses.iter().enumerate() {
            let Some(clause) = clause else { continue };
            for (k, expr) in clause.iter().enumerate() {
                let value = self.value(expr, if i == 0 { Length } else { Angle })?;
                if i == 0 && value.abs() > 100_000.0 {
                    return expr.token.fail("RANGE", "Translation exceeds ±100000 mm.");
                }
                [&mut t.at, &mut t.rotate, &mut t.spin][i][k] = value;
            }
        }
        Ok(t)
    }

    fn surface(&self, args: &[Expr]) -> Result<Vec<f64>> {
        let one = |arg: &Expr| {
            let value = self.value(arg, Scalar)?;
            if !(0.0..=1.0).contains(&value) {
                return arg.token.fail("RANGE", "Metalness, roughness, opacity and glow range from 0 to 1.");
            }
            Ok(value)
        };
        args.iter().map(one).collect()
    }

    /// Every hole with its axis.
    fn holes(&mut self, form: &PartForm) -> Result<Vec<(usize, [f64; 4])>> {
        let mut result = Vec::new();
        for drill in &form.drills {
            let n = match &drill.count {
                Some(count) => hole_count(count, &evaluate(count, &self.values, &[])?)?,
                None => 1,
            };
            if result.len() + n as usize > MAX_HOLES {
                return drill.token.fail("LIMIT", format!("More than {MAX_HOLES} holes in one part."));
            }
            charge(&self.program.caps, &drill.token, &mut self.spent, drill.cost, n - drill.paid)?;
            for i in 0..n {
                if let Some(b) = drill.binding {
                    self.values[b] = Some(Quantity::new(Scalar, i as f64));
                }
                let mut hole = [0.0; 4];
                for (k, arg) in drill.args.iter().enumerate() {
                    hole[k] = self.value(arg, if k == 3 { Scalar } else { Length })?;
                }
                result.push((drill.axis, hole));
            }
        }
        Ok(result)
    }

    /// Check that a block fits before entering it, without paying yet.
    fn affordable(&self, token: &Token, c: Cost, times: u64) -> Result<()> {
        charge(&self.program.caps, token, &mut self.spent.clone(), c, times)
    }

    fn visit(&mut self, body: &[Statement], path: &str, stack: &mut Vec<Transform>, depth: u32) -> Result<()> {
        if depth > 32 {
            return self.program.token.fail("LIMIT", "Expanded component/block depth exceeds 32.");
        }
        let caps = self.program.caps;
        for Statement { token, action, local } in body {
            charge(&caps, token, &mut self.spent, *local, 1)?;
            match action {
                Action::Define => {}
                Action::Value { binding, expr, literal } => {
                    let value = evaluate(expr, &self.values, &[])?;
                    if let Some((start, end)) = *literal {
                        let name = self.program.names[*binding].clone();
                        self.params.push(Param { name, value: value.clone(), raw: self.source[start..end].into(), start, end });
                    }
                    self.values[*binding] = Some(value);
                }
                Action::Repeat { label, binding, count, body } => {
                    let n = repeat_count(count, &evaluate(count, &self.values, &[])?)?;
                    // Pay even for empty iterations. Check the remaining work before entering.
                    charge(&caps, token, &mut self.spent, cost(n, 0, 0), 1)?;
                    self.affordable(token, body.cost, n)?;
                    for i in 0..n {
                        self.values[*binding] = Some(Quantity::new(Scalar, i as f64));
                        self.visit(&body.statements, &format!("{path}/{label}[{i}]"), stack, depth + 1)?;
                    }
                }
                Action::If { label, test, body, otherwise } => {
                    let chosen = if self.value(test, Kind::Bool)? != 0.0 { Some(body) } else { otherwise.as_ref() };
                    if let Some(chosen) = chosen {
                        // Only the chosen block is paid for.
                        self.affordable(token, chosen.cost, 1)?;
                        self.visit(&chosen.statements, &format!("{path}/{label}"), stack, depth + 1)?;
                    }
                }
                Action::Group { label, transforms, body } => {
                    stack.push(self.transform(transforms)?);
                    self.visit(&body.statements, &format!("{path}/{label}"), stack, depth + 1)?;
                    stack.pop();
                }
                Action::Instance { label, parameters, body, args, transforms } => {
                    let local = self.transform(transforms)?;
                    let inputs = args.iter().map(|a| evaluate(a, &self.values, &[])).collect::<Result<Vec<_>>>()?;
                    self.affordable(token, body.cost, 1)?;
                    for (p, input) in parameters.iter().zip(inputs) {
                        self.values[*p] = Some(input);
                    }
                    stack.push(local);
                    self.visit(&body.statements, &format!("{path}/{label}"), stack, depth + 1)?;
                    stack.pop();
                }
                Action::Part { label, form } => {
                    let part = self.part(token, format!("{path}/{label}"), form, stack, depth)?;
                    self.parts.push(part);
                }
            }
        }
        Ok(())
    }

    /// The solids of cut, union or intersect, one list for each statement that makes any.
    fn solids(&mut self, token: &Token, op: &str, body: &Block, id: &str, depth: u32) -> Result<Vec<Vec<Part>>> {
        self.affordable(token, body.cost, 1)?;
        let outside = std::mem::take(&mut self.parts);
        let mut groups = Vec::new();
        for (i, statement) in body.statements.iter().enumerate() {
            self.visit(std::slice::from_ref(statement), id, &mut Vec::new(), depth + 1)?;
            let made = std::mem::take(&mut self.parts);
            if let Some(p) = made.iter().find(|p| p.transforms.iter().any(|t| t.spin != [0.0; 3])) {
                let error = Error::new("SOLID", format!("A solid inside {op} cannot spin.")).at(p.line, p.column);
                return Err(error.hint(Some("Put spin on the whole part, after the block.")));
            }
            if !made.is_empty() {
                groups.push(made);
            } else if op == "cut" && groups.is_empty() && !matches!(body.statements[i].action, Action::Value { .. }) {
                let message = "The first solid in cut is the one that stays, and here it is missing.";
                return statement.token.fail("SOLID", message);
            }
        }
        self.parts = outside;
        if groups.len() < 2 && (op != "union" || groups.iter().map(Vec::len).sum::<usize>() < 2) {
            return token.hinted("SOLID", format!("{op} needs at least two solids in its block."), hints::usage(op));
        }
        Ok(groups)
    }

    fn part(&mut self, token: &Token, id: String, form: &PartForm, stack: &[Transform], depth: u32) -> Result<Part> {
        let local = self.transform(&form.transforms)?;
        let mut args = form.args.iter().zip(&form.kinds).map(|(a, k)| self.value(a, *k)).collect::<Result<Vec<_>>>()?;
        if !form.corners.is_empty() {
            let lead = if &*form.op == "extrude" { 1 } else { 2 };
            let points: Vec<[f64; 2]> = args[lead..].chunks_exact(2).map(|p| [p[0], p[1]]).collect();
            let mut corners = Vec::new();
            for c in &form.corners {
                let size = self.value(&c.args[0], c.kinds[0])?;
                let steps = c.args.get(1).map(|a| self.value(a, Scalar)).transpose()?;
                corners.push((c.point, size, steps, &*c.token.raw == "fillet"));
            }
            let place = &form.corners[0].token;
            let shaped = crate::kernel::shape_corners(&points, &corners).map_err(|e| e.at(place.line, place.column))?;
            args.truncate(lead);
            args.extend(shaped.into_iter().flatten());
        }
        if &*form.op == "assetPart" && args.len() == 1 {
            args.extend([0.0, 0.0]);
        }
        let mut transforms = stack.to_vec();
        transforms.push(local);
        let color = match &form.color_expr {
            Some(expr) => {
                let q = evaluate(expr, &self.values, &[])?;
                require(expr, &q, Kind::Color)?;
                q.color.expect("color")
            }
            None => form.color.clone(),
        };
        let (along_y, across): (Vec<_>, Vec<_>) = self.holes(form)?.into_iter().partition(|(axis, _)| *axis == 1);
        let holes = (!along_y.is_empty()).then(|| along_y.into_iter().map(|(_, hole)| hole).collect());
        let cross_holes = (!across.is_empty()).then_some(across);
        let solids = form.solids.as_ref().map(|body| self.solids(token, &form.op, body, &id, depth)).transpose()?;
        let edge = match &form.edge {
            Some((list, kinds)) => {
                let mut edge = [0.0, 1.0];
                for (i, arg) in list.iter().enumerate() {
                    edge[i] = self.value(arg, kinds[i])?;
                }
                Some(edge)
            }
            None => None,
        };
        let material = form.material.as_ref().map(|m| self.surface(m)).transpose()?;
        let glow = form.glow.as_ref().map(|g| self.surface(g)).transpose()?.map(|g| g[0]);
        let density = match &form.density {
            Some(list) => {
                let value = self.value(&list[0], Scalar)?;
                if value == 0.0 || !(0.0..=25_000.0).contains(&value) {
                    let hint = Some("Steel is about 7850, aluminium 2700, oak 700.");
                    return list[0].token.hinted("RANGE", "Density is in kg/m3, above 0 and at most 25000.", hint);
                }
                Some(value)
            }
            None => None,
        };
        Ok(Part {
            id,
            op: form.op.clone(),
            args,
            color,
            transforms,
            line: token.line,
            column: token.column,
            holes,
            cross_holes,
            solids,
            edge,
            material,
            glow,
            density,
        })
    }
}

/// Check a program and expand it into a flat list of parts.
pub fn compile(source: &str) -> Result<Plan> {
    let parser = Parser { tokens: lex(source)?, at: 0, nodes: 0, dialect: 2, inside: 0, caps: STANDARD, scopes: vec![], bindings: vec![] };
    let program = parser.parse()?;
    let mut expander =
        Expander { program: &program, source, values: vec![None; program.bindings], spent: Cost::default(), params: vec![], parts: vec![] };
    expander.visit(&program.body.statements, &program.scene, &mut Vec::new(), 0)?;
    if expander.parts.is_empty() {
        return program.token.fail("EMPTY", "Scene must produce at least one part.");
    }
    Ok(Plan { scene: program.scene.clone(), params: expander.params, parts: expander.parts, large: program.caps == LARGE })
}
