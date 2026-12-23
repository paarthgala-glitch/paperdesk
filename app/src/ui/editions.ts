import type { NewDoc } from "../lib/repo";

// Built-in readings remain outside the user's library until explicitly saved.
function edition(slug: string, title: string, genre: string, tags: string[], paragraphs: string[]): NewDoc {
  const text = paragraphs.join("\n\n");
  return {
    title, genre, tags, text, words: text.split(/\s+/).length, kind: "article",
    html: paragraphs.map((p) => "<p>" + p + "</p>").join(""),
    author: "Paperdesk Editions", siteName: "Starter collection", leadImage: "/covers/" + slug + ".svg",
    url: "", sourceKey: "edition:" + slug, published: "", summary: "", extractor: "paste",
    previewOnly: false, userSet: { genre: true, tags: true },
  };
}

export const editions = [
  edition("alone", "The Joys of Being Alone", "Personal essay", ["Solitude", "Attention", "Everyday life"], [
    "The first time I went to the cinema alone, I bought two tickets. Habit, I told the woman behind the glass.",
    "She slid one ticket back through the little brass opening and gave me my change. Inside, I walked all the way down to the third row, a place nobody I knew liked to sit.",
    "The screen was enormous. A woman crossed a field in a yellow dress, and I had to turn my head to follow her.",
    "Afterwards I took the long way home. I had no idea whether the film was good. The question usually came up before we even reached the stairs.",
    "By the river I remembered a detail. A boy had been standing at the edge of the field with a bicycle. For the whole length of that slow walk, he had patiently held the gate open for her.",
    "I still go with friends most Fridays. Sometimes on a Tuesday I buy a single ticket, sit close enough to see the grain, and give myself the walk home.",
  ]),
  edition("tomorrow", "Echoes of Tomorrow", "Short fiction", ["Time", "Memory", "Family"], [
    "The radio in my mother’s kitchen ran a day ahead. We discovered this when it announced a snow day under a cloudless sky.",
    "By morning, the garden gate had disappeared.",
    "We tried recording the lottery numbers. On playback the tape held only the gentle clatter of my mother washing up, and a few bars of a song I almost knew.",
    "Years later I brought the radio home. It kept ordinary time in my apartment. The tape, though, still worked.",
    "Sometimes I put it on while I cook. A plate slides into the rack. A spoon falls into the sink. A voice at the far end of the kitchen asks if I’ll be home for dinner tomorrow.",
    "There’s a click, a little hiss, and then my own young voice, wonderfully certain, saying yes.",
  ]),
  edition("garden", "A Small Garden", "Nature", ["Gardening", "Seasons", "Home"], [
    "In April I measured the balcony. There was room for three pots if I agreed to stand sideways to water them.",
    "I planted basil, tomatoes and a packet of seeds with no name. The packet had come tucked inside a secondhand book about birds.",
    "The basil went into sandwiches. The tomatoes got as far as four small green marbles before the heat set in.",
    "In the third pot a single stalk grew so tall I tied it to the railing with a shoelace. By August the leaves were as big as my hands.",
    "One morning a goldfinch landed on the bowed head of a sunflower. It hung upside down, picking out the seeds in neat little rows.",
    "In September I put six seeds in an envelope and slipped it between the pages of the book.",
  ]),
  edition("guitar", "The Old Guitar", "Music", ["Practice", "Listening", "Craft"], [
    "My uncle taught me to tune a guitar by putting my ear against its side. The wood smelled faintly of oranges.",
    "Play these two, he said, and listen for the little engine. There it was, a quick uneven pulse underneath the notes.",
    "I turned a peg. The engine got faster. I turned it back, very slowly.",
    "We sat on the steps until the little engine stopped. Through the open window behind us came the sound of a knife on a chopping board and the broadcast of a cricket match.",
    "That was the whole lesson. He handed me the case and went inside to help with dinner.",
    "I have a tuner now. It clips to the headstock and glows green when the string is right. Every so often I switch it off and lean down to listen.",
  ]),
];

export function imageFor(article: NewDoc) {
  const edition = editions.find(d => d.sourceKey === article.sourceKey);
  if (edition && article.leadImage === edition.leadImage) return edition.leadImage.replace(".svg", "-wide.svg");
  return article.leadImage;
}
