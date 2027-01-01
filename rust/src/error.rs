//! One error type for the whole program: a code, a place and, when possible, a repair.
use std::fmt;

/// Where the geometry fails.
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    /// In the coordinates inside the block in which the solids are combined.
    pub at: [f64; 3],
    /// The names of the solids that meet there, once they are known.
    pub solids: Vec<String>,
    /// The number of the statement that was being added, when that is known.
    pub added: Option<usize>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
    pub line: u32,
    pub column: u32,
    pub hint: Option<String>,
    /// The hole that does not fit and the largest radius that would.
    pub fit: Option<(usize, f64)>,
    pub place: Option<Box<Place>>,
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Error { code, message: message.into(), line: 1, column: 1, hint: None, fit: None, place: None }
    }
    pub fn at(mut self, line: u32, column: u32) -> Self {
        self.line = line;
        self.column = column;
        self
    }
    /// Remember the first place that is given; a later one is farther from the cause.
    pub fn near(mut self, at: [f64; 3]) -> Self {
        self.place.get_or_insert_with(|| Box::new(Place { at, solids: vec![], added: None }));
        self
    }
    pub fn hint(mut self, hint: Option<impl Into<String>>) -> Self {
        self.hint = hint.map(Into::into);
        self
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{} {} {}", self.line, self.column, self.code, self.message)?;
        if let Some(hint) = &self.hint {
            write!(f, "\n  Hint: {hint}")?;
        }
        Ok(())
    }
}

impl std::error::Error for Error {}
