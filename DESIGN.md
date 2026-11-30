# Gadse – design

## Character

A small, chunky **black cat** drawn as a soft silhouette.

- **Body:** one fuzzy black shape (#141414) with no inner lines. The edge is slightly rough, like felt or fur.
- **Sticker rim:** a thin cream outline (#fffaf2) around the whole cat. It keeps the cat readable on dark wallpapers and gives it a cozy sticker look.
- **Face:** cream **ring eyes** carry nearly all the expression. There are two short cream whisker strokes on each side. There's no mouth (except when she yawns). Optional tiny white vampire fangs can be switched on in the dev panel (idea stage).
- **Accents:** small white hearts when petted, no outline, chalky like her face lines (the same line boil, each one a little lopsided); they pop in with a little overshoot, float up with a gentle sway and tilt, slow down, then shrink a little and fade, and soft blue "thinking" dots when dreamy. No blush, no brow marks.
- **Motion:** slow and soft. She breathes all the time, and her tail sways gently. When she changes pose there's a little squash, never a hard cut.

### Eye vocabulary
| Eyes | Meaning |
|---|---|
| ◯ ◯ rings | awake, curious |
| ◯ ◯ looking sideways | looking around |
| ◒ ◒ half-lidded | dreamy, sleepy, content |
| ︶ ︶ closed | asleep |
| ︿ ︿ happy arcs | being petted |
| big ◯ ◯ | surprised, being picked up |

## Poses
- **Sit:** front-facing, chunky, tail curled around her side. The default pose.
- **Loaf:** two simple soft blobs overlapping: a big round dome (its underside bulging too) and a smaller oval head in front of it, lower and to the right (or everything the other way round: lying down from sitting she picks a side each time, from any other pose she lies the way she faces). One ear on the head. The tail rises from the dome in an S-curve with a hooked tip; asleep it curls around her rear and rests on the floor under her. Lying down: she sinks into herself, then pours out sideways into the puddle. Getting up: the puddle gathers itself and she pops up with a little overshoot. (Both shapes merge as one soft blob while changing.) Whenever she lies down (on her back too) her eyes stay: they ride on top of the blob, from where they were to where they end up. (Frame by frame: `design/liedown.html`.)
- **Sleep:** loaf with closed eyes and slower breathing. Two ways: curled up with the tail wrapped around her (`sleep`), or all stretched out with the tail lying straight and flat on the floor behind her (`sleep-flat`); she picks one each time she falls asleep.
- **Peek:** only her head shows over an edge (the box in the intro, later window edges and screen sides).
- **Walk:** side view, one soft organic shape without bumps of its own: the outline is drawn every frame from where her tail and legs are, so the back runs on into the tail, the rump into the hind legs, the chest into the front legs, and the belly is a single arch between them. Body, very short stubby legs (thick where they meet the body, ending in a round foot) and tail are drawn as one merged silhouette (soft rounded joins where legs and tail grow out of the body); the tail trails out of the rump and rises in one easy curve. The big sitting head sits low on the chest (no neck), turned three-quarters toward you so both ring eyes show (with whiskers on both sides). The legs move in a real cat's walk (back left, front left, back right, front right) with soft knees. Motion is calm: a gentle bob, a hint of rocking, head, ears and tail following a beat later. The leg speed matches how fast she moves so her feet don't slide. Walking left is the same pose mirrored (see Turning around); getting up and sitting down use the soft blob transition.
- **Crouch** (focused on something): side view, a tall round back with the rear up, the front pressed down and the face low over the front paws, the tail standing up with a hooked tip.
- **Stand:** half turned to us, in her walking proportions (the same big head and stubby legs): a round arched back, everything narrowing a little toward the feet, the tail straight up with its tip bent. No outlines.
- **Back:** lying on her back, her big head on its side (eyes one above the other), a round belly, stubby legs in the air, both front paws held up at her chest (plain ink, no shading or outline), the tail lying out behind her on the floor with its tip curling up.
- All side-on poses are drawn facing right and mirrored when she faces left.
- **Turning around:** never a flat flip. She comes around toward us like something solid: her length shortens while her thickness (rump and chest) shows, the head sweeps across at its full size (a touch bigger and lower, it's closer to us) and looks straight at us midway, the four legs come apart left and right and take little steps on the spot. The head leads, the body follows, the tail swings round last. Every part blends into its mirror image, so nothing jumps where the mirroring switches over. On her back she doesn't turn. (Frame by frame: `design/turn.html`.)
- *Later:* stretch (front down, butt up), scratch/paw-swipe, lying on top of a window.

## States
Everything she can look like is one list of states (`STATES` in `src/cat.js`). Each state names its pose and its look; switching to a state with the other pose plays the lie-down / get-up transition.
- **Sitting:** `sit`, `sit-stare`, `sit-playful`, `sit-tired`, `sit-sad`, `sit-petted`, `sit-startled`, `sit-scratch`, `held`.
- **Scratching** (`sit-scratch`): she sits facing you and scratches at the inside of the screen like a cat at a window. Her chunky front legs grow out of the top of her chest and reach up in front of her face (they're closer to the screen), close to the middle: a stroke starts above her head between the ears and drags down over her face. The legs are the same ink as her chest where they start and turn a touch lighter toward the paws, so they read in front of her black head without any outline and melt into her body. The paws take turns: one reaches up, plants on the glass for a moment, pulls a long way down (quick at first, then slowing from the friction) and rests there until its next turn; the other starts its pull a little before that one is done, so they overlap. Three to six strokes, then a breather of a second or two; no two take the same time. No two strokes are the same: each starts a little higher or lower and further in or out, and has its own length, slant and bend; her head leans a little toward the pulling paw. Each drag leaves three faint cream lines on the glass that follow the paw's actual path and fade once it lifts; a finished mark stays where it was drawn, on the screen: when she's picked up, walks off or is called home, the marks stay behind (in a separate transparent, click-through window) and fade there. She mostly does it when she wants attention (low affection), a few strokes at a time.
- **Walking:** `walk` (at ease: head low, ears relaxed, the tail trailing low behind her) and `walk-proud` (tail up like a flag, held stiff, with just the tip bent, chest out and up, head high, ears perked, a springier step, a bit faster). Walking, every stride sends a soft wave down her tail (barely any when proud). She often walks proud when she's full of energy and content.
- **Running:** the walking body at a gallop (long strides, hind and front legs working in pairs, rocking). `walk-run` is a happy dash: head and tail up, ears perked. `walk-chase` is after something: head forward, ears back, the tail streaming behind.
- **Focused:** `focus` (crouched and staring, perfectly still but for the tip of her tail; her feet never move. Before she's off she slowly sinks lower, barely shifting her weight, the head dead still). Petted while focused, she forgets about it, lies down and stays there, content.
- **Standing:** `stand`, when something catches her attention: on any stroll (about one in four; afterwards she usually walks on), or at the end of a run or a chase. Petted while standing, she sits down.
- **On her back:** `back-play` and `back-petted`. She goes from one thing to the next: lazing with her paws waving a little, batting at something above her with uneven swipes (her eyes on it), hugging it and kicking with her hind feet, wriggling from side to side, a long stretch with her eyes shut, or holding quite still and looking at you. Every leg moves like a spring, so one thing flows into the next.
- **Lying** (made for the flat pose: the ear lies flat to the side and only perks up when she's alert, the eyes barely change size): `lie`, `lie-content`, `lie-watch`, `lie-tired`, `lie-petted`, `lie-startled`, `sleep`.
- Ears always stay on the head: their roots reach deep into it and their turning is limited per pose.

## Moods (simple)
Two hidden values drive her behaviour:
- **Energy** drains slowly while she's awake and refills while she sleeps. Low energy means she lies down, then falls asleep.
- **Affection** goes up when you pet her and slowly fades. When it's low she wants attention: she scratches at the screen (later: she scratches after the cursor). When it's high she's content (more dreamy looks and purring).

## Interactions
- **Click:** pet her (happy eyes, purr wiggle, hearts). Clicking a sleeping cat wakes her up.
- Hearts and dream bubbles belong to the spot on the screen, like scratch marks: when she's picked up, walks off or is called home, the ones still in the air stay behind and float on there (in the marks window).
- **Drag:** pick her up (big eyes, she dangles). The tail and ears can't be clicked or grabbed (clicks go through them). How she hangs depends on where you grab her:
  - **head:** dangles from the scruff, body stretches down. Lying down (on her belly or her back) it's always the head, wherever you grab her.
  - **body:** held around the belly like a heavy sack: head sinks into her shoulders, tail hangs, she swings only a little.
  - Either way her two little hind feet slide out from under her and dangle, swinging a beat behind her body and paddling a tiny bit; they tuck away again when she's put down.
  - **Letting go:** she doesn't spring back up into her old spot: she drops and lands a little below where her dangling feet were (never below the taskbar). She stretches a touch as she falls, lands softly with a few small chalky dust puffs, and her body gives one juicy jelly wobble (a squash, one rebound, then still). Her whole window falls, moved every frame like when walking, so she never jumps.
- **Right-click:** settings.
- *Later:* she reacts when the cursor is near her and swipes at it.

## Idle behaviours
- **Now:** look around, dreamy stare with thinking dots, ear twitch, tail swish, yawning, lying down, sleeping, smacking in her sleep.
- **Yawning** (sitting or lying, on top of whatever she's doing): her eyes squeeze shut into the closed arcs while she breathes in and tips her head back: her head looks shorter (its top sinks back toward the chin), the ears fold back and get small, the eyes move up toward the top of her head with their outer ends curving down, and the whiskers dip at the sides. Her mouth opens slowly and wide, moving up into her face while her eyes move up to make room, holds there a moment, then closes fairly quickly. Her eyes stay squeezed shut until the mouth is closed, then open straight back to how they were (no half-open lids), and an ear flicks. The mouth is small, smooth filled shapes with no outlines, in quiet colours that don't call attention to themselves: a dusky red opening (a soft egg, a little wider near the top), a slightly lighter tongue lying in the bottom of it and four tiny soft off-white fangs for depth. It stays inside her head (no dropping chin). She yawns more the more tired she is, once more right before she dozes off, and when she wakes up slowly.
- **Playing on her back:** not only after a chase: sitting or lying, with energy, she sometimes just rolls over and plays a while, the more content the more often. Afterwards she sits up or stays lying. Petted on her back, she stays there.
- **Smacking** (only asleep, either way of sleeping): now and then she smacks her lips, dreaming of something tasty. Three to five slow little chews, no two alike: a small version of the yawning mouth (no fangs) opens softly and closes a little quicker, her head nodding a touch along; her eyes stay shut. Waking up or being picked up ends it.
- **Roaming** (setting "Wander around", on by default): when she's sitting and has energy she sometimes gets up and walks a little way left or right along the line she's sitting on, staying on her screen. Walking tires her a bit faster. Clicking, grabbing or right-clicking her stops her.
  - **Chasing:** when she's lively she sometimes spots something (only she sees it): she crouches and stares, quite still, then slowly sinks lower and off she runs, a good deal faster than any walk. It ends with a little skid (a puff of dust) and then she flops over and plays on her back (40%), changes her mind, pulls up short and just stands there for a while (35%), or sits down. Now and then she changes her mind before even running. Clicking, grabbing or right-clicking her stops it at any point.
  - **Playful runs:** more often than that she just dashes about because she feels like it: no focus, one to three dashes back and forth, then she sits down, stands a while or flops onto her back.
  - **Fetching a letter:** rarely (at most every 20 minutes, with energy to spare) she walks off the nearer side of her screen instead (never toward a neighbouring screen, so she's simply out of sight past the edge), stays away for 15–45 s and comes back in from the same side, walking proud with a small cream envelope with a pink heart seal in her mouth. The top edge of the envelope disappears into her mouth, her fangs (in a fang phase) bite into it, outlined so they show on the paper. She sits down somewhere and waits: calm and content, no sad or restless moods, no yawning with it in her mouth, no lying down, no strolls, until she's clicked. Then she drops it: it falls out of her mouth, bounces once on the floor in front of her paws and stays there, while she glances down at it now and then. Clicking the letter opens it: it flies up and unfolds into a small note above her head (clear of her ears), scribbled lines in her ink (a handwriting face) and a little blossom in the corner, a different one each time (a five-petal flower in pink, blue or lilac, a cherry blossom or a daisy), while she looks up at it. When she sits too high on the screen for the note to fit above her, it opens below her instead and she looks down at it. The note says something short and silly or sweet ("what's up pookie", "*meow*", "i want to bite u", "remember to treat yourself well", "u owe me 1 (one) treat", ...; late at night "it's late. go to bed. i'll keep watch"), each one once before any repeats. Clicking the note (or her) folds it up again and it's gone; she's pleased, and only now free to do other things. Picking her up while the letter is on the floor: she snatches it back into her mouth; while the note is open: it's put away. Stopping her on the way out (or while she's away) brings her straight back into view without a letter; stopping her on the way back she sits there with it.
- **Later:**
  - wander along the bottom of the screen (drop down to it first)
  - lie or sleep on top of an open window
  - peek from behind a window or the screen edge
  - stretch after waking up
  - scratch after the mouse pointer

## First start (one time intro), planned
1. A closed parcel sits at the bottom of the screen.
2. Click it and a speech bubble says "Seems like there's post for you…"
3. The next clicks make it wobble, then shake harder.
4. The box opens, the cat peeks out, and the bubble says "Oh, a new friend!"
5. A small name field appears. The name is saved and used from then on (in the menu, in bubbles).
6. After that the app always starts with the regular cat.
