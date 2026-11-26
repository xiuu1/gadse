# Gadse – design

## Character

A small, chunky **black cat** drawn as a soft silhouette.

- **Body:** one fuzzy black shape (#141414) with no inner lines. The edge is slightly rough, like felt or fur.
- **Sticker rim:** a thin cream outline (#fffaf2) around the whole cat. It keeps the cat readable on dark wallpapers and gives it a cozy sticker look.
- **Face:** cream **ring eyes** carry nearly all the expression. There's a tiny pink nose dot and two short cream whisker strokes on each side. There's no mouth.
- **Accents:** pink toe beans (only when paws face the viewer), pink blush ticks when happy, small black sticker hearts, and soft blue "thinking" dots when dreamy.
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
- **Loaf:** lying on her belly, head to the side, tail hanging.
- **Sleep:** loaf with closed eyes, slower breathing and "z z Z".
- **Peek:** only her head shows over an edge (the box in the intro, later window edges and screen sides).
- *Later:* stretch (front down, butt up), walk cycle, scratch/paw-swipe, lying on top of a window.

## Moods (simple)
Two hidden values drive her behaviour:
- **Energy** drains slowly while she's awake and refills while she sleeps. Low energy means she lies down, then falls asleep.
- **Affection** goes up when you pet her and slowly fades. When it's low she wants attention (later: she scratches after the cursor). When it's high she's content (more dreamy looks and purring).

## Interactions
- **Click:** pet her (happy eyes, purr wiggle, hearts). Clicking a sleeping cat wakes her up.
- **Drag:** pick her up (big eyes, she dangles).
- **Right-click:** settings.
- *Later:* she reacts when the cursor is near her and swipes at it.

## Idle behaviours
- **Now:** look around, dreamy stare with thinking dots, ear twitch, tail swish, lying down, sleeping.
- **Later:**
  - wander along the bottom of the screen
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
