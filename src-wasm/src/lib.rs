//! Browser/WASM-ready JSON entrypoint over `scribetrace-core` pure domain functions.
//! Compiles with zero OS/filesystem/network dependencies (`default-features = false`)
//! and zero `unsafe { ... }` blocks.

use std::sync::Mutex;

use scribetrace_core::domain::{
    classify_line, compute_milestone_diff, marks_at_current_view, merge_events, milestones,
    sort_for_display, visible, Event, EventBody, LineClass, Purge,
};

#[derive(Debug)]
struct ParsedRaw {
    display: Vec<Event>,
    notes: Vec<String>,
    skipped_lines: usize,
}

fn parse_display_events_detailed(jsonl: &str) -> ParsedRaw {
    let mut events: Vec<Event> = Vec::new();
    let mut notes: Vec<String> = Vec::new();
    let mut skipped_lines = 0usize;

    for line in jsonl.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match classify_line(trimmed.as_bytes()) {
            LineClass::Valid(ev) => events.push(*ev),
            LineClass::Other { .. } => {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                    if val.get("type").and_then(|v| v.as_str()) == Some("note_snapshot") {
                        if let Some(md) = val
                            .get("payload")
                            .and_then(|p| p.get("markdown"))
                            .and_then(|m| m.as_str())
                        {
                            notes.push(md.to_owned());
                        }
                    }
                }
            }
            LineClass::Bad(_) => {
                skipped_lines += 1;
            }
        }
    }

    let merged = merge_events(events);
    let purges: Vec<Purge> = merged
        .iter()
        .filter_map(|ev| match &ev.body {
            EventBody::Purge(p) => Some(Purge {
                id: ev.id.clone(),
                device: ev.device.clone(),
                seq: ev.seq,
                ts: ev.ts.clone(),
                covers: p.covers.clone(),
            }),
            _ => None,
        })
        .collect();
    let vis = visible(&merged, &purges).visible;
    ParsedRaw {
        display: sort_for_display(&vis),
        notes,
        skipped_lines,
    }
}

/// Parses `.scribetrace.jsonl`, merges, applies `purge` & `milestone_restore`, and returns
/// normalized events, milestones, active marks, DOI, notes, and skipped-line count as JSON.
pub fn parse_jsonl_to_state(jsonl: &str) -> Result<String, String> {
    let parsed = parse_display_events_detailed(jsonl);
    let ms = milestones(&parsed.display);
    let marks = marks_at_current_view(&parsed.display);
    let doi = parsed.display.iter().rev().find_map(|ev| match &ev.body {
        EventBody::PaperMetadata(meta) => meta.doi.clone(),
        _ => None,
    });
    serde_json::to_string(&serde_json::json!({
        "events": parsed.display,
        "milestones": ms,
        "marks": marks,
        "doi": doi,
        "notes": parsed.notes,
        "skippedLines": parsed.skipped_lines,
    }))
    .map_err(|e| e.to_string())
}

/// Parses JSONL event lines, merges, applies purge visibility, and returns sorted milestones as JSON.
pub fn list_milestones_from_jsonl(jsonl: &str) -> Result<String, String> {
    let parsed = parse_display_events_detailed(jsonl);
    let list = milestones(&parsed.display);
    serde_json::to_string(&list).map_err(|e| e.to_string())
}

/// Parses JSONL event lines and returns the JSON `MilestoneDiff` between `from_id` and `to_id`.
pub fn diff_milestones_from_jsonl(
    jsonl: &str,
    from_id: &str,
    to_id: &str,
) -> Result<String, String> {
    let parsed = parse_display_events_detailed(jsonl);
    let diff = compute_milestone_diff(&parsed.display, from_id, to_id)
        .ok_or_else(|| "milestone_missing".to_owned())?;
    serde_json::to_string(&diff).map_err(|e| e.to_string())
}

static WASM_INPUT: Mutex<Vec<u8>> = Mutex::new(Vec::new());
static WASM_OUTPUT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// Allocates/resizes the shared input buffer for safe host writes.
#[no_mangle]
pub extern "C" fn st_input_ptr(len: usize) -> usize {
    let Ok(mut guard) = WASM_INPUT.lock() else {
        return 0;
    };
    guard.resize(len, 0);
    guard.as_ptr() as usize
}

/// Returns the linear-memory byte offset of the last evaluation output buffer.
#[no_mangle]
pub extern "C" fn st_output_ptr() -> usize {
    let Ok(guard) = WASM_OUTPUT.lock() else {
        return 0;
    };
    guard.as_ptr() as usize
}

fn write_wasm_result(result: Result<String, String>) -> usize {
    let payload = match result {
        Ok(json) => format!("{{\"ok\":{json}}}"),
        Err(err) => {
            let escaped = serde_json::to_string(&err).unwrap_or_else(|_| "\"internal\"".to_owned());
            format!("{{\"err\":{escaped}}}")
        }
    };
    let Ok(mut out) = WASM_OUTPUT.lock() else {
        return 0;
    };
    out.clear();
    out.extend_from_slice(payload.as_bytes());
    out.len()
}

/// Evaluates a WASM bridge operation (`1 = parse_jsonl`, `2 = list_milestones`, `3 = diff_milestones`)
/// over contiguous UTF-8 slices placed in `WASM_INPUT`. Returns byte length of `WASM_OUTPUT`.
#[no_mangle]
pub extern "C" fn st_eval(op: u32, len_a: usize, len_b: usize, len_c: usize) -> usize {
    let input_copy = {
        let Ok(guard) = WASM_INPUT.lock() else {
            return write_wasm_result(Err("lock_failed".to_owned()));
        };
        guard.clone()
    };
    let Some(slice_a) = input_copy.get(..len_a) else {
        return write_wasm_result(Err("bad_bounds".to_owned()));
    };
    let Ok(str_a) = std::str::from_utf8(slice_a) else {
        return write_wasm_result(Err("invalid_utf8".to_owned()));
    };

    let result = match op {
        1 => parse_jsonl_to_state(str_a),
        2 => list_milestones_from_jsonl(str_a),
        3 => {
            let end_b = len_a.saturating_add(len_b);
            let end_c = end_b.saturating_add(len_c);
            let (Some(sb), Some(sc)) = (input_copy.get(len_a..end_b), input_copy.get(end_b..end_c))
            else {
                return write_wasm_result(Err("bad_bounds".to_owned()));
            };
            match (std::str::from_utf8(sb), std::str::from_utf8(sc)) {
                (Ok(str_b), Ok(str_c)) => diff_milestones_from_jsonl(str_a, str_b, str_c),
                _ => Err("invalid_utf8".to_owned()),
            }
        }
        _ => Err("unknown_op".to_owned()),
    };

    write_wasm_result(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasm_bridge_parses_jsonl_and_computes_diff() {
        let jsonl = r##"
{"v":1,"id":"00000000-0000-4000-8000-000000000001","device":"web-1","seq":1,"ts":"2026-11-01T00:00:00Z","author":"Me","type":"mark_import","payload":{"key":"k1","kind":"highlight","text":"First","comment":null,"color":"#ffd400","page_index":0,"added":"2026-11-01T00:00:00Z","modified":null}}
{"v":1,"id":"00000000-0000-4000-8000-000000000002","device":"web-1","seq":2,"ts":"2026-11-01T00:01:00Z","author":"Me","type":"milestone","payload":{"label":"Skim","reason":"import","upto":{"web-1":1}}}
{"v":1,"id":"00000000-0000-4000-8000-000000000003","device":"web-1","seq":3,"ts":"2026-11-02T00:00:00Z","author":"Me","type":"mark_import","payload":{"key":"k2","kind":"highlight","text":"Second","comment":null,"color":"#5fbf7a","page_index":1,"added":"2026-11-02T00:00:00Z","modified":null}}
{"v":1,"id":"00000000-0000-4000-8000-000000000004","device":"web-1","seq":4,"ts":"2026-11-02T00:01:00Z","author":"Me","type":"milestone","payload":{"label":"Deep","reason":"refresh","upto":{"web-1":3}}}
{"v":1,"id":"00000000-0000-4000-8000-000000000005","device":"web-1","seq":5,"ts":"2026-11-02T00:02:00Z","author":"Me","type":"note_snapshot","payload":{"markdown":"Summary note"}}
"##;
        let list_json = list_milestones_from_jsonl(jsonl).expect("milestones json");
        assert!(list_json.contains("Skim"));
        assert!(list_json.contains("Deep"));

        let diff_json = diff_milestones_from_jsonl(
            jsonl,
            "00000000-0000-4000-8000-000000000002",
            "00000000-0000-4000-8000-000000000004",
        )
        .expect("diff json");
        assert!(diff_json.contains("\"k2\""));

        let state_json = parse_jsonl_to_state(jsonl).expect("state json");
        assert!(state_json.contains("\"Summary note\""));
        assert!(state_json.contains("\"skippedLines\":0"));
    }
}
