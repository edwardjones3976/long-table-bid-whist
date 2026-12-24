/**
 * The backyard party's guests, drawn as everyone else is (world/Avatars.tsx) at the places world/guests.ts works out.
 */
import { useFrame } from "@react-three/fiber";
import { useMemo, useState } from "react";
import { BoxGeometry, Group, Mesh, MeshLambertMaterial } from "three";
import { noRaycast } from "../controls/Hands";
import { Avatar } from "./Avatars";
import { guestAt, GUESTS, type Guest } from "./guests";

/** A cook's long spatula, from the palm on past the fingers. */
function makeSpatula(): Group {
  const steel = new MeshLambertMaterial({ color: "#b9bec4" });
  const handle = new Mesh(new BoxGeometry(0.025, 0.34, 0.012), steel);
  handle.position.y = -0.2;
  const blade = new Mesh(new BoxGeometry(0.1, 0.13, 0.008), steel);
  blade.position.y = -0.42;
  const spatula = new Group().add(handle, blade);
  spatula.traverse((object) => (object.raycast = noRaycast));
  return spatula;
}

function PartyGuest({ guest }: { guest: Guest }) {
  const cooks = guest.id.startsWith("cook");
  const tool = useMemo(() => (cooks ? makeSpatula() : undefined), [cooks]);
  return <Avatar member={{ id: `guest-${guest.id}`, name: "", look: guest.look }} seat={null} status={undefined} mine={false} guest tool={tool} place={(now) => guestAt(guest, now)} />;
}

export function Party() {
  // One guest arrives a frame: building every figure in the same one would hold up the view.
  const [here, setHere] = useState(0);
  useFrame(() => {
    if (here < GUESTS.length) setHere(here + 1);
  });
  return (
    <>
      {GUESTS.slice(0, here).map((guest) => (
        <PartyGuest key={guest.id} guest={guest} />
      ))}
    </>
  );
}
