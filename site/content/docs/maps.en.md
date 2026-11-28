# Maps and places

Fabro shows places and routes on an interactive map, in the conversation, on the desktop app and in Fabro Anywhere. No API key, no account.

## Ask
- “Show me the museums near the Old Port in Marseille.”
- “Route from home to the station by bike.”
- “How long on foot from Bellecour to Fourvière?”
- “Save this café as a favourite.”

The map appears above the answer. Routes show the distance, the time and the main turns. Times are estimates without live traffic.

## Full screen and marking places
**Full screen** on a map opens a larger view where you can:
- click anywhere to **mark a place**: give it a name, a note and a type (favourite, home, work);
- search an address;
- see **My places** and jump to one.

The **+** next to a place in the list saves it in one tap.

## My places
Saved places are what Fabro uses when you say “home”, “work” or the name of a favourite. Open them in Settings → My places to rename or delete them.

On the phone, places are kept per profile. When Fabro Anywhere is linked to your PC, the AI uses the PC's places (the two lists aren't synced yet).

## Your position
Fabro uses your position only if you allow it.
- **Desktop**: Settings → General → Position: *Ask*, *Always* or *Never*. Fabro tries the system's location, then Windows location, then an approximate position from your connection (the city), and says when it is approximate.
- **Phone**: the browser asks for permission.

Your position is never sent to UFStudios. It goes only to the map services, to search around you or draw a route.

## The services behind it
MapLibre draws the map, OpenFreeMap serves the map tiles (OpenStreetMap data), Photon finds places, and OSRM by FOSSGIS computes routes. They are free public services: Fabro uses them with care.
