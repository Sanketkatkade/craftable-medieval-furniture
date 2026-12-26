import {
  EntityComponentTypes,
  EquipmentSlot,
  GameMode,
  ItemStack,
  system,
  world,
} from "@minecraft/server";

const NS = "medieval_furniture";
const SEAT = `${NS}:seat`;
const SAILS = `${NS}:windmill_sails`;
const DIRECTIONS = ["north", "west", "south", "east"];
const YAW = { north: 180, west: 90, south: 0, east: -90 };
const DIRECTION = "minecraft:cardinal_direction";
const DYES = [
  "white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray",
  "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black",
];
const REPLACEABLE = new Set([
  "minecraft:air", "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern",
  "minecraft:large_fern", "minecraft:snow_layer", "minecraft:deadbush", "minecraft:short_dry_grass",
  "minecraft:tall_dry_grass", "minecraft:leaf_litter", "minecraft:vine",
]);

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

function rotate([x, y, z], permutation, params) {
  const direction = DIRECTIONS.indexOf(permutation.getState(DIRECTION));
  const turns = (direction - DIRECTIONS.indexOf(params.front) + 4) % 4;
  for (let i = 0; i < turns; i++) [x, z] = [z, -x];
  return { x, y, z };
}

function partIndex(permutation, params) {
  if (params.parts.length === 1) return 0;
  const row = params.columns < params.parts.length ? permutation.getState(`${NS}:row`) : 0;
  return permutation.getState(`${NS}:part`) + row * params.columns;
}

function partPermutation(permutation, params, index) {
  if (params.parts.length === 1) return permutation;
  const part = permutation.withState(`${NS}:part`, index % params.columns);
  if (params.columns >= params.parts.length) return part;
  return part.withState(`${NS}:row`, Math.floor(index / params.columns));
}

function getOrigin(location, permutation, params) {
  const offset = rotate(params.parts[partIndex(permutation, params)], permutation, params);
  return { x: location.x - offset.x, y: location.y - offset.y, z: location.z - offset.z };
}

function getBlock(dimension, location) {
  try {
    return dimension.getBlock(location);
  } catch {
    return undefined;
  }
}

function isPart(block, permutation, params, index) {
  return (
    block?.typeId === permutation.type.id &&
    block.permutation.getState(DIRECTION) === permutation.getState(DIRECTION) &&
    partIndex(block.permutation, params) === index
  );
}

function notify(player, key) {
  system.run(() => player?.onScreenDisplay.setActionBar({ translate: `${NS}.${key}` }));
}

function beforePlace(event, { params }) {
  const { block, dimension, player } = event;
  let permutation = event.permutationToPlace;
  if (params.wall) {
    const face = event.face.toLowerCase();
    if (!DIRECTIONS.includes(face)) {
      event.cancel = true;
      notify(player, "needs_wall");
      return;
    }
    permutation = permutation.withState(DIRECTION, face);
    event.permutationToPlace = permutation;
  }
  if (params.parts.length === 1) return;
  const origin = { x: block.location.x, y: block.location.y, z: block.location.z };
  const locations = params.parts.map((part) => add(origin, rotate(part, permutation, params)));
  const free = locations.every((location, index) => {
    if (index === 0) return true;
    const target = getBlock(dimension, location);
    return target !== undefined && REPLACEABLE.has(target.typeId);
  });
  if (!free) {
    event.cancel = true;
    notify(player, "needs_space");
    return;
  }
  system.run(() => {
    if (!isPart(getBlock(dimension, origin), permutation, params, 0)) return;
    locations.forEach((location, index) => {
      if (index === 0) return;
      getBlock(dimension, location)?.setPermutation(partPermutation(permutation, params, index));
    });
  });
}

function onBreak({ block, dimension, brokenBlockPermutation: permutation }, { params }) {
  if (params.parts.length === 1) return;
  const origin = getOrigin(block.location, permutation, params);
  params.parts.forEach((part, index) => {
    const target = getBlock(dimension, add(origin, rotate(part, permutation, params)));
    if (isPart(target, permutation, params, index)) target.setType("minecraft:air");
  });
}

function dye(block, dimension, player, params) {
  const hand = player.getComponent(EntityComponentTypes.Equippable);
  const item = hand?.getEquipment(EquipmentSlot.Mainhand);
  const color = DYES.findIndex((name) => item?.typeId === `minecraft:${name}_dye`);
  if (color < 0) return false;
  const permutation = block.permutation;
  if (permutation.getState(`${NS}:color`) === color) return true;
  const origin = getOrigin(block.location, permutation, params);
  params.parts.forEach((part, index) => {
    const target = getBlock(dimension, add(origin, rotate(part, permutation, params)));
    if (!isPart(target, permutation, params, index)) return;
    target.setPermutation(target.permutation.withState(`${NS}:color`, color));
  });
  if (player.getGameMode() !== GameMode.Creative) {
    if (item.amount > 1) {
      item.amount--;
      hand.setEquipment(EquipmentSlot.Mainhand, item);
    } else {
      hand.setEquipment(EquipmentSlot.Mainhand);
    }
  }
  dimension.playSound("dye.use", block.center());
  return true;
}

function sit(block, dimension, player, params) {
  if (player.isSneaking || player.getComponent(EntityComponentTypes.Riding)) return;
  const permutation = block.permutation;
  const origin = getOrigin(block.location, permutation, params);
  const center = { x: origin.x + 0.5, y: origin.y, z: origin.z + 0.5 };
  const reach = ({ x, z }) => (x - block.x - 0.5) ** 2 + (z - block.z - 0.5) ** 2;
  const spots = params.seats
    .map((seat) => add(center, rotate(seat, permutation, params)))
    .sort((a, b) => reach(a) - reach(b));
  const free = spots.find(
    (location) => !dimension.getEntities({ type: SEAT, location, maxDistance: 0.3 }).length,
  );
  if (!free) return;
  const seat = dimension.spawnEntity(SEAT, free);
  seat.setRotation({ x: 0, y: YAW[permutation.getState(DIRECTION)] });
  if (!seat.getComponent(EntityComponentTypes.Rideable)?.addRider(player)) seat.remove();
}

function onInteract({ block, dimension, player }, { params }) {
  if (!player) return;
  if (params.dyeable && dye(block, dimension, player, params)) return;
  if (params.seats?.length) sit(block, dimension, player, params);
}

function placeSails({ source: player, block, blockFace }) {
  const face = blockFace.toLowerCase();
  if (!DIRECTIONS.includes(face)) {
    notify(player, "needs_wall");
    return;
  }
  const target = { north: block.north(), west: block.west(), south: block.south(), east: block.east() }[face];
  if (!target || !REPLACEABLE.has(target.typeId)) {
    notify(player, "needs_space");
    return;
  }
  const wall = { north: [0, 1], west: [1, 0], south: [0, -1], east: [-1, 0] }[face];
  const sails = target.dimension.spawnEntity(SAILS, {
    x: target.x + 0.5 + wall[0] * 0.125,
    y: target.y,
    z: target.z + 0.5 + wall[1] * 0.125,
  });
  sails.setRotation({ x: 0, y: YAW[face] });
  if (player.getGameMode() === GameMode.Creative) return;
  const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
  const stack = container?.getItem(player.selectedSlotIndex);
  if (stack?.typeId !== SAILS) return;
  if (stack.amount > 1) {
    stack.amount--;
    container.setItem(player.selectedSlotIndex, stack);
  } else {
    container.setItem(player.selectedSlotIndex);
  }
}

system.beforeEvents.startup.subscribe(({ blockComponentRegistry, itemComponentRegistry }) => {
  blockComponentRegistry.registerCustomComponent(`${NS}:furniture`, {
    beforeOnPlayerPlace: beforePlace,
    onBreak,
    onPlayerInteract: onInteract,
  });
  itemComponentRegistry.registerCustomComponent(`${NS}:place_sails`, { onUseOn: placeSails });
});

world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: player, hitEntity: sails }) => {
  if (sails?.typeId !== SAILS || player?.typeId !== "minecraft:player") return;
  const { dimension, location } = sails;
  sails.remove();
  if (player.getGameMode() !== GameMode.Creative) dimension.spawnItem(new ItemStack(SAILS), location);
});

system.runInterval(() => {
  for (const id of ["overworld", "nether", "the_end"]) {
    for (const seat of world.getDimension(id).getEntities({ type: SEAT })) {
      const used = seat.getComponent(EntityComponentTypes.Rideable)?.getRiders().length;
      const block = getBlock(seat.dimension, seat.location);
      if (!used || !block?.typeId.startsWith(`${NS}:`)) seat.remove();
    }
  }
}, 20);
