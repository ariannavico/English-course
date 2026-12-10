/**
 * A couple of texts to start on before the learner pastes their own, written
 * for this app (no third-party text to copy). One everyday narrative, one
 * opinion piece with the discourse markers a B2 answer needs.
 */

export interface SampleText {
  title: string;
  source: string;
  text: string;
}

export const SAMPLE_TEXTS: SampleText[] = [
  {
    title: "Una mattina storta",
    source: "testo di esempio · racconto quotidiano",
    text: `My alarm went off at six, and for once I got up straight away.
I made some coffee, looked out of the window and realised it was pouring with rain.
Of course, I couldn't find my umbrella anywhere.
By the time I got to the bus stop, I was completely soaked.
The bus was late, the driver apologised twice, and nobody seemed to mind.
When I finally walked into the office, my colleague took one look at me and started laughing.
It wasn't the best start to a Monday, but honestly, it could have been worse.`,
  },
  {
    title: "Lavorare da casa: un'opinione",
    source: "testo di esempio · argomentazione B1/B2",
    text: `A lot of people say that working from home is the best thing that happened to them.
On the one hand, I can see why: you save time, you avoid the commute, and you decide when to take a break.
On the other hand, I think we tend to forget what we lose.
Conversations that used to happen in a corridor now need a meeting in the calendar.
Besides, it is much harder to tell how a colleague is really doing through a screen.
What I would argue is that neither option works on its own.
In my experience, a couple of days in the office is enough to keep a team together, as long as the rest of the week stays flexible.`,
  },
];
