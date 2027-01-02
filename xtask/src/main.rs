use std::{
    env, fs,
    process::{Command, ExitCode},
};

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn cargo(args: &[&str]) -> Result<(), String> {
    let cargo = env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let status = Command::new(cargo)
        .args(args)
        .status()
        .map_err(|e| format!("Could not launch cargo: {e}"))?;
    if !status.success() {
        return Err(format!("cargo {} failed ({status})", args.join(" ")));
    }
    Ok(())
}

fn command(program: &str, args: &[&str]) -> Result<(), String> {
    println!("\n==> {program} {}", args.join(" "));
    let status = Command::new(program)
        .args(args)
        .status()
        .map_err(|e| format!("Could not launch {program} (missing prerequisite?): {e}"))?;
    if !status.success() {
        return Err(format!("{program} {} failed ({status})", args.join(" ")));
    }
    Ok(())
}

fn npm(args: &[&str]) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut full = vec!["/d", "/c", "npm.cmd"];
        full.extend_from_slice(args);
        command("cmd", &full)
    }
    #[cfg(not(windows))]
    {
        command("npm", args)
    }
}

fn rust_checks() -> Result<(), String> {
    cargo(&["fmt", "--all", "--", "--check"])?;
    cargo(&[
        "clippy",
        "--locked",
        "--workspace",
        "--all-targets",
        "--",
        "-D",
        "warnings",
    ])?;
    cargo(&["test", "--workspace", "--locked", "--all-targets"])
}

fn frontend_checks() -> Result<(), String> {
    npm(&["run", "typecheck"])?;
    npm(&["run", "test"])?;
    command(
        "node",
        &[
            "--test",
            "scripts/study-benchmark.node-check.mjs",
            "scripts/summarize-interaction-recording.node-check.mjs",
        ],
    )
}

fn desktop_check() -> Result<(), String> {
    if !cfg!(target_os = "windows") {
        return Err("Desktop interaction check requires an unlocked Windows desktop; no desktop check was run".into());
    }
    npm(&[
        "run",
        "tauri",
        "--",
        "build",
        "--no-bundle",
        "--",
        "--locked",
    ])?;
    command(
        "powershell",
        &[
            "-NoProfile",
            "-File",
            "scripts/desktop-smoke.ps1",
            "-Executable",
            "target/release/lens-desktop.exe",
            "-Samples",
            "1",
        ],
    )
}

fn run(args: &[String]) -> Result<(), String> {
    match args {
        [cmd] if cmd == "test" => cargo(&["test", "--workspace", "--locked", "--all-targets"]),
        [cmd] if cmd == "rust" => rust_checks(),
        [cmd] if cmd == "frontend" => frontend_checks(),
        [cmd] if cmd == "desktop" => desktop_check(),
        [cmd] if cmd == "verify" => { rust_checks()?; frontend_checks()?; desktop_check() },
        [cmd, metric, path] if cmd == "latency" => {
            let budget = budget_ms(metric).ok_or_else(|| format!("Unknown metric: {metric}"))?;
            let input = fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
            let report = summarize(&input)?;
            println!(
                "{metric} (ms) n={} p50={} p95={} p99={} max={} target={budget}",
                report.count, report.p50, report.p95, report.p99, report.max
            );
            if report.p95 > budget {
                return Err("p95 exceeds the target".into());
            }
            Ok(())
        }
        _ => Err("Usage: cargo xtask test | rust | frontend | desktop | verify | latency <metric> <samples.txt>".into()),
    }
}

fn budget_ms(metric: &str) -> Option<f64> {
    Some(match metric {
        "typing" => 16.7,
        "typing-large" => 33.0,
        "equation" | "quiz" => 30.0,
        "quick-ask" | "tab" | "search" => 100.0,
        "lecture-open" => 250.0,
        "tex-warm" => 300.0,
        "startup-warm" => 1500.0,
        _ => return None,
    })
}

#[derive(Debug, PartialEq)]
struct Report {
    count: usize,
    p50: f64,
    p95: f64,
    p99: f64,
    max: f64,
}

fn summarize(input: &str) -> Result<Report, String> {
    let mut samples = Vec::new();
    for (i, line) in input.lines().enumerate() {
        let value = line
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite() && *v >= 0.0)
            .ok_or_else(|| format!("Invalid duration at line {}", i + 1))?;
        samples.push(value);
    }
    let count = samples.len();
    if count == 0 {
        return Err("No samples".into());
    }
    samples.sort_unstable_by(f64::total_cmp);
    // Nearest rank. Preserve the observed tail rather than interpolating it away.
    let percentile = |p: usize| samples[(p * count).div_ceil(100) - 1];
    Ok(Report {
        count,
        p50: percentile(50),
        p95: percentile(95),
        p99: percentile(99),
        max: samples[count - 1],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_observed_percentiles_on_unsorted_samples() {
        let data = (1..=100)
            .rev()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join("\r\n");
        assert_eq!(
            summarize(&data).unwrap(),
            Report {
                count: 100,
                p50: 50.0,
                p95: 95.0,
                p99: 99.0,
                max: 100.0,
            }
        );
    }

    #[test]
    fn handles_ties_and_small_samples() {
        assert_eq!(summarize("0").unwrap().p99, 0.0);
        assert_eq!(summarize("1\n2\n2\n4\n").unwrap().p95, 4.0);
    }

    #[test]
    fn rejects_missing_or_invalid_measurements() {
        for value in ["", "-1", "inf", "NaN", "5\n\n7", "1.2ms", "1e999"] {
            assert!(summarize(value).is_err(), "{value}");
        }
    }

    #[test]
    fn requires_a_known_metric() {
        assert_eq!(budget_ms("typing"), Some(16.7));
        assert_eq!(budget_ms("typo"), None);
    }
}
