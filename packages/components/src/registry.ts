import type { ComponentDefinition, ComponentRegistry } from "@onda/contracts";
import {
  array1DComponent,
  array2DComponent,
  codeListingComponent,
  curveComponent,
  narratorComponent,
  pointComponent,
  pointerComponent,
  trajectoryComponent,
} from "./builtin.js";

export function createRegistry(definitions: ComponentDefinition[]): ComponentRegistry {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  return {
    get(id) {
      return byId.get(id);
    },
    all() {
      return [...byId.values()];
    },
  };
}

export function createBuiltinRegistry(): ComponentRegistry {
  return createRegistry([
    array1DComponent,
    array2DComponent,
    pointerComponent,
    codeListingComponent,
    narratorComponent,
    curveComponent,
    trajectoryComponent,
    pointComponent,
  ]);
}
