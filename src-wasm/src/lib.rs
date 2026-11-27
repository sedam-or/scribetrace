//! Browser/WASM-ready JSON entrypoint over `scribetrace-core` pure domain functions.
//! Compiles with zero OS/filesystem/network dependencies (`default-features = false`).

use scribetrace_core::domain::{
    compute_milestone_diff, merge_events, milestones, sort_for_display, visible, Event, EventBody,
    Purge,
};

fn parse_display_events(jsonl: &str) -> Vec<Event> {
    let mut events: Vec<Event> = Vec::new();
    for line in jsonl.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(ev) = serde_json::from_str::<Event>(trimmed) {
            events.push(ev);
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
    sort_for_display(&vis)
}

/// Parses JSONL event lines, merges, applies purge visibility, and returns sorted milestones as JSON.
pub fn list_milestones_from_jsonl(jsonl: &str) -> Result<String, String> {
    let display = parse_display_events(jsonl);
    let list = milestones(&display);
    serde_json::to_string(&list).map_err(|e| e.to_string())
}

/// Parses JSONL event lines and returns the JSON `MilestoneDiff` between `from_id` and `to_id`.
pub fn diff_milestones_from_jsonl(
    jsonl: &str,
    from_id: &str,
    to_id: &str,
) -> Result<String, String> {
    let display = parse_display_events(jsonl);
    let diff = compute_milestone_diff(&display, from_id, to_id)
        .ok_or_else(|| "milestone_missing".to_owned())?;
    serde_json::to_string(&diff).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasm_bridge_parses_jsonl_and_computes_diff() {
        let jsonl = r##"
{"v":1,"id":"e1","device":"web-1","seq":1,"ts":"2026-11-01T00:00:00Z","author":"Me","type":"mark_import","payload":{"key":"k1","kind":"highlight","text":"First","comment":null,"color":"#ffd400","page_index":0,"added":"2026-11-01T00:00:00Z","modified":null}}
{"v":1,"id":"m1","device":"web-1","seq":2,"ts":"2026-11-01T00:01:00Z","author":"Me","type":"milestone","payload":{"label":"Skim","reason":"import","upto":{"web-1":1}}}
{"v":1,"id":"e2","device":"web-1","seq":3,"ts":"2026-11-02T00:00:00Z","author":"Me","type":"mark_import","payload":{"key":"k2","kind":"highlight","text":"Second","comment":null,"color":"#5fbf7a","page_index":1,"added":"2026-11-02T00:00:00Z","modified":null}}
{"v":1,"id":"m2","device":"web-1","seq":4,"ts":"2026-11-02T00:01:00Z","author":"Me","type":"milestone","payload":{"label":"Deep","reason":"refresh","upto":{"web-1":3}}}
"##;
        let list_json = list_milestones_from_jsonl(jsonl).expect("milestones json");
        assert!(list_json.contains("Skim"));
        assert!(list_json.contains("Deep"));

        let diff_json = diff_milestones_from_jsonl(jsonl, "m1", "m2").expect("diff json");
        assert!(diff_json.contains("\"k2\""));
    }
}
