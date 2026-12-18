# Build notes

Four iterations, each measured on the ladder's own simulator before upload.

1. **Starter:** 20.8% win rate against brawler/holder/hunter, hulls blocked by buildings on 15.3% of their
   ticks, 33.5 refused orders per game. The starter probes seven headings one and a half tiles ahead, which is
   not enough in a city.
2. **Breadth-first fields:** one distance field per objective, followed downhill. 71.7% win rate, blocked
   share 2.3%, but 160 refused orders per game - all of them `ammo`: tanks kept firing with an empty magazine.
3. **Fire discipline and resupply:** skip firing on an empty magazine, drive to spawn to refill, finish wounded
   targets first, backpedal inside a third of gun range. 78.3%.
4. **CPU budget:** the first field implementation swept all 16k cells inside a tick and the arena's smoke test
   rejected the upload with `tick: interrupted` on the nature map. The fix was incremental work: fields are
   built across ticks with generation counters on reusable buffers, so no tick does more than a few hundred
   cells. The smoke test then passed on all three map families with at most 3 interrupt units per tick against
   a budget of 41.

Draft variants measured over 36 games each: two tanks and an APC 83%, two tanks and artillery 83%, two tanks
and two scouts 81%, one tank two scouts and an APC 42%, two APCs and two scouts 0%. The uploaded version drafts
two tanks and artillery.
