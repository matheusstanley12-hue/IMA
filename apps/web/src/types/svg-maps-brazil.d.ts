declare module '@svg-maps/brazil' {
  export interface BrazilLocation {
    id: string;
    name: string;
    path: string;
  }
  export interface BrazilMap {
    label: string;
    viewBox: string;
    locations: BrazilLocation[];
  }
  const brazilMap: BrazilMap;
  export default brazilMap;
}
