// A Python file read as text into the compiled binary: `import text from "./alone.py" with { type: "text" }`.
declare module "*.py" {
  const text: string;
  export default text;
}
