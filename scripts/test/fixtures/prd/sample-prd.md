# Corner shop: the PRD a build follows

**Version 1.2**, 3 Jan 2027, about 09:00 Europe/Zurich: the second draft.

## 3. Gates

### 3.3 Stop points (the session pauses and reports)
0. Before obeying an instruction that conflicts with this PRD.
1. Before any migration change.
2. After the first phase: report and continue.

---

## 10. Plan

### Phase 0: repair (before anything else)
- **R0.1** Confirm the gate of the machine the session runs on.
- **R0.1a** **Clean up**, regenerable files only.
  - Measure before and after.
  - Never remove backups.

### Phase 1: the shop
- **R1** One status module.
- **R2** Shelves: `shelf-a|shelf-b` and the till.

## 12. Decisions

| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Card or cash | **Both** | people carry either |
| D2 | Opening hours | **9 to 6** | the street is empty before |

## Appendix D: item index

| ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop |
|---|---|---|---|---|---|---|
| R0.1 | 0 | Session-start gate | 3.2 | — | gate reading recorded | — |
| R0.1a | 0 | Capacity cleanup | 3.2, 7.4 | — | `df` before and after | — |
| R1 | 1 | **Status** module | 2.1 | — | status tests | — |
| R2 | 1 | Shelves | 4, 6.1 | `shelf-a|shelf-b`, `till-*` | shelf walk | 1 (D1) |
| S0, S0b | II | Safety now | Part II 2.1 | — | security tests | 6 |
| Rubbish | 1 | Not an item | | | | |
| R2 | 1 | Shelves again | | | | |

## Appendix E: after

| ID | Phase | Item |
|---|---|---|
| R99 | 9 | Not in the index |
