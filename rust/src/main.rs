//! The `solidtext` command.
use solidtext::error::Error;
use solidtext::{bom, glb, json, open, png, scene::Scene, stl};
use std::fs::OpenOptions;
use std::io::{self, Read, Write};
use std::process::ExitCode;

const HELP: &str = r#"Solidtext: a small declarative 3D language.

Usage:
  solidtext check <file> [--set name=value]... [--json]
  solidtext build <file> -o <out.glb|out.stl> [--set name=value]... [--time seconds] [--force]
  solidtext render <file> -o <out.png> [--set name=value]... [--size 900x600] [--view iso|front|side|top] [--force]
  solidtext parts <file> [-o <out.csv>] [--set name=value]... [--comma] [--force]
  solidtext help
  solidtext --version

Use "-" as <file> to read the source from standard input.

check   parts, triangles, bounds (mm), total volume and parameters. The volume is
        the sum over parts, so overlapping material is counted more than once.
build   GLB (metres) or binary STL (millimetres, world space, one file for the
        whole scene, Y up). Separate parts are not merged; union does that.
render  software preview of the scene as a PNG; no GPU needed.
        front looks along -Z, side looks along -X, top looks down.
parts   parts list with quantities, dimensions, pipe lengths and mass. Mass needs
        density() in the source. --comma writes decimal commas and semicolons.

Existing output files are replaced only with --force.
Write negative times as --time=-1.
Exit codes: 0 success, 1 error in the source or files, 2 usage error."#;

enum Stop {
    Usage(String),
    Failure(String),
}
use Stop::{Failure, Usage};
fn usage<T>(message: impl Into<String>) -> Result<T, Stop> {
    Err(Usage(message.into()))
}

#[derive(Default)]
struct Arguments {
    words: Vec<String>,
    used: Vec<&'static str>,
    output: Option<String>,
    set: Vec<(String, String)>,
    time: Option<String>,
    size: Option<String>,
    view: Option<String>,
    help: bool,
    version: bool,
}

fn arguments(list: impl Iterator<Item = String>) -> Result<Arguments, Stop> {
    let mut a = Arguments::default();
    let mut list = list.peekable();
    while let Some(word) = list.next() {
        if word == "-" || !word.starts_with('-') {
            a.words.push(word);
            continue;
        }
        let (name, inline) = match word.split_once('=') {
            Some((name, value)) if word.starts_with("--") => (name.to_string(), Some(value.to_string())),
            _ => (word, None),
        };
        let name = match name.as_str() {
            "-o" | "--output" => "output",
            "--set" => "set",
            "--time" => "time",
            "--size" => "size",
            "--view" => "view",
            "--force" => "force",
            "--json" => "json",
            "--comma" => "comma",
            "-h" | "--help" => "help",
            "-v" | "--version" => "version",
            _ => return usage(format!("Unknown option {name}.")),
        };
        if !matches!(name, "help" | "version") {
            a.used.push(name);
        }
        if matches!(name, "force" | "json" | "comma" | "help" | "version") {
            if inline.is_some() {
                return usage(format!("--{name} does not take a value."));
            }
            a.help |= name == "help";
            a.version |= name == "version";
            continue;
        }
        let value = match inline {
            Some(value) => value,
            None => match list.next_if(|v| !v.starts_with('-')) {
                Some(value) => value,
                None => return usage(format!("--{name} needs a value. Write a value that starts with - as --{name}=VALUE.")),
            },
        };
        match name {
            "output" => a.output = Some(value),
            "time" => a.time = Some(value),
            "size" => a.size = Some(value),
            "view" => a.view = Some(value),
            _ => match value.split_once('=') {
                Some((name, value)) if !name.is_empty() => a.set.push((name.into(), value.into())),
                _ => return usage("--set expects name=value."),
            },
        }
    }
    Ok(a)
}

fn read(file: &str) -> Result<String, Stop> {
    let mut bytes = Vec::new();
    let done = if file == "-" { io::stdin().read_to_end(&mut bytes).map(|_| ()) } else { std::fs::read(file).map(|b| bytes = b) };
    done.map_err(|e| Failure(format!("Cannot read {file} ({e}).")))?;
    String::from_utf8(bytes).map_err(|_| Failure(format!("Source is not valid UTF-8: {file}")))
}

fn fixed(v: f64) -> String {
    let text = format!("{v:.3}");
    let text = text.trim_end_matches('0').trim_end_matches('.');
    if text == "-0" {
        "0".into()
    } else {
        text.into()
    }
}

fn summary(scene: &Scene) -> String {
    let [low, high] = scene.bounds;
    let row = |v: [f64; 3], gap: &str| v.map(fixed).join(gap);
    let params = &scene.plan.params;
    let mut text = format!(
        "Scene: {}\nParts: {}\nTriangles: {}\nBounds (mm): min {}, max {}\nSize (mm): {}\nVolume (mm3, sum of parts): {}\nParameters: {}",
        scene.plan.scene,
        scene.plan.parts.len(),
        scene.triangles,
        row(low, " "),
        row(high, " "),
        row([high[0] - low[0], high[1] - low[1], high[2] - low[2]], " x "),
        fixed(scene.volume()),
        if params.is_empty() { "none" } else { "" }
    );
    for p in params {
        text += &format!("\n  {} = {} ({})", p.name, p.raw, p.value.kind.name());
    }
    text
}

fn run() -> Result<u8, Stop> {
    let a = arguments(std::env::args().skip(1))?;
    if a.version {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return Ok(0);
    }
    let command = a.words.first().map(String::as_str);
    if a.help || command == Some("help") {
        println!("{HELP}");
        return Ok(0);
    }
    let Some(command) = command else { return usage("Missing command.") };
    let allowed: &[&str] = match command {
        "check" => &["set", "json"],
        "build" => &["output", "set", "time", "force"],
        "parts" => &["output", "set", "comma", "force"],
        "render" => &["output", "set", "size", "view", "force"],
        _ => return usage(format!("Unknown command {command}.")),
    };
    let [_, file] = a.words.as_slice() else { return usage(format!("{command} expects exactly one source file.")) };
    if let Some(name) = a.used.iter().find(|n| !allowed.contains(n)) {
        return usage(format!("--{name} does not apply to {command}."));
    }
    let label = if file == "-" { "<stdin>" } else { file };
    let report = |e: &Error| {
        eprintln!("{label}:{e}");
        Ok(1)
    };
    if command == "check" {
        let result = open(&read(file)?, &a.set);
        if a.used.contains(&"json") {
            let body = match &result {
                Ok(scene) => format!("\"ok\":true,\"errors\":[],\"stats\":{}", json::stats(scene)),
                Err(e) => format!("\"ok\":false,\"errors\":[{}],\"stats\":null", json::error(e)),
            };
            println!("{{\"file\":{},{body}}}", json::quote(label));
        }
        return match result {
            Err(e) => report(&e),
            Ok(scene) => {
                if !a.used.contains(&"json") {
                    println!("{}", summary(&scene));
                }
                Ok(0)
            }
        };
    }

    let extension = a.output.as_ref().and_then(|o| o.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if a.output.is_none() && command != "parts" {
        return usage(format!("{command} needs -o <output>."));
    }
    let mut options = png::Options::default();
    match command {
        "parts" if a.output.is_some() && extension != "csv" => return usage("parts writes .csv files."),
        "build" if extension != "glb" && extension != "stl" => return usage("build writes .glb or .stl files."),
        "build" => {
            let time = a.time.as_deref().map_or(Ok(0.0), str::parse::<f64>);
            options.time = match time {
                Ok(t) if t.abs() <= 1e9 => t,
                _ => return usage("--time expects a number of seconds."),
            };
        }
        "render" => {
            if extension != "png" {
                return usage("render writes .png files.");
            }
            if let Some(size) = &a.size {
                let parsed = size.split_once('x').and_then(|(w, h)| Some((w.parse().ok()?, h.parse().ok()?)));
                let Some((width, height)) = parsed else { return usage("--size expects WIDTHxHEIGHT, for example 900x600.") };
                (options.width, options.height) = (width, height);
            }
            png::check_size(options.width, options.height).map_err(|e| Usage(e.message))?;
            if let Some(view) = &a.view {
                if !png::VIEWS.contains(&view.as_str()) {
                    return usage(format!("--view expects {}.", png::VIEWS.join(", ")));
                }
                options.view = view;
            }
        }
        _ => {}
    }
    let source = read(file)?;
    let made = open(&source, &a.set).and_then(|scene| match command {
        "parts" => Ok(bom::csv(&bom::parts(&scene), a.used.contains(&"comma")).into_bytes()),
        "render" => png::encode(&scene, options),
        _ if extension == "glb" => glb::encode(&scene, options.time),
        _ => stl::encode(&scene, options.time),
    });
    let bytes = match made {
        Ok(bytes) => bytes,
        Err(e) => return report(&e),
    };
    let Some(output) = &a.output else {
        // A terminal does not need the byte order mark that spreadsheets look for.
        return io::stdout().write_all(&bytes[3..]).map(|_| 0).map_err(|e| Failure(e.to_string()));
    };
    let mut file = OpenOptions::new();
    file.write(true);
    if a.used.contains(&"force") {
        file.create(true).truncate(true)
    } else {
        file.create_new(true)
    };
    match file.open(output).and_then(|mut f| f.write_all(&bytes)) {
        Ok(()) => println!("Wrote {output} ({} bytes)", bytes.len()),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(Failure(format!("{output} already exists. Use --force to overwrite."))),
        Err(e) => return Err(Failure(format!("Cannot write {output} ({e})."))),
    }
    Ok(0)
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code.into(),
        Err(Usage(message)) => {
            eprintln!("solidtext: {message}\nRun \"solidtext help\" for usage.");
            2.into()
        }
        Err(Failure(message)) => {
            eprintln!("solidtext: {message}");
            1.into()
        }
    }
}
