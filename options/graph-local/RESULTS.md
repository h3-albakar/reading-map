# Design 1, local focus: scenario results

Tested at 375x812 and ~1100x760 in the in-app browser against map.json (14 roads, 370 items).

1. Ten minutes on the bus: PASS. "My next read" is the start centre: the read, labelled, with a pulsing ring, Open/Done in the bottom card (1 tap). Never more than ~12 nodes at 375px.
2. Goal from scratch: PASS. Search "gradient boosting" offers the road and the idea; picking either turns on the path: prerequisites from other roads (prob, ml, trees) in reading order along a serpentine chain, goal last, everything else gone. Reads already done are skipped.
3. Find a person: PASS. "terence parr" lists a Person result first; the centre becomes the person with their reads below and the roads they sit on above; tapping a read shows what it needs and unlocks. People are parsed from the author string (comma, "and", "&", brackets stripped).
4. I know the basics: PASS. Ticking reads fills them (road colour); newly ready reads get a halo, and "My next read" and the pulse move on. Checked by ticking 2 reads via RM.tick: the centre read flipped needs -> ready.
5. Switching fields: PARTIAL. Centring on a road shows the roads it connects to (tap to hop); centring on a read shows its prerequisites and unlocks across roads, and "also taught on another road" links. There is no single view of all interchange reads between two chosen roads; you follow them one hop at a time.
6. My own pile: PARTIAL. "My links" centre shows the pile as its own cluster, each link with a dotted line to its nearest map read (matched by shared title words, a heuristic) or counted as "unplaced". Open and Remove are on the card. Placement quality depends on the titles; links with no matching words stay unplaced.
