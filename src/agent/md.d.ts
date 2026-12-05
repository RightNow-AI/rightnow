// A .md file imported `with { type: "text" }` is its text (Bun declares only .txt).
declare module "*.md" {
  const text: string;
  export default text;
}
