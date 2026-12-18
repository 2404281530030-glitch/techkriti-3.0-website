declare module "*.jsx" {
  const C: import("react").ComponentType<Record<string, unknown>>;
  export default C;
}
