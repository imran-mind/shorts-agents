// E46 S46.4 (#165): three ideas for someone who has made nothing yet, about their own topic.
const short = (topic: string) => {
  const t = topic.trim().replace(/\s+/g, " ");
  return t.length <= 60 ? t : t.slice(0, 60).replace(/\s+\S*$/, "");
};

export function firstIdeas(topic: string): { title: string; ideas: string[] } {
  const t = short(topic);
  if (!t) return { title: "Need an idea? Try one of these", ideas: ["One lesson I learned this week", "A mistake my students often make", "The question my students ask most"] };
  return { title: `Three ideas about ${t}`, ideas: [`3 mistakes beginners make with ${t}`, `${t.charAt(0).toUpperCase()}${t.slice(1)}, explained in one minute`, `One thing I wish I knew earlier about ${t}`] };
}
