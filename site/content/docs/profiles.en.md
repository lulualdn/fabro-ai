# Profiles and privacy

## Profiles
Up to **4 profiles per device**, in the desktop app and in Fabro Anywhere. Each profile has its own conversations, memory, settings, keys and places. Useful for a shared family computer, or to keep work and personal apart.

- **Desktop**: click your name at the bottom of the sidebar to switch, add or edit a profile. The profile picker also opens at start when there is more than one.
- **Fabro Anywhere**: Settings → Profiles.

### With or without password
A profile can have a password, or not.
- In **Fabro Anywhere**, a password encrypts the profile's data in the browser (AES-GCM, with a key derived from the password by PBKDF2, 310 000 rounds). Without the password, the data can't be read, even by someone with access to the browser's storage. There is no recovery: a forgotten password means a lost profile.
- On the **desktop**, the password keeps other people out of the profile in the app.

## What stays on your computer
Everything, by default: conversations, memory, files, models, knowledge bases, saved places. Fabro has no account and no server that stores your conversations.

## What can leave it, and when
| When | What leaves | Where it goes |
| --- | --- | --- |
| You use an online model | the messages of that conversation | the provider you chose |
| You use Fabro Cloud (Anywhere) | the messages of that conversation | the open model providers behind Fabro Cloud |
| Web search | the search words | your search engine (SearXNG on your PC, or DuckDuckGo meanwhile) |
| Maps | places searched, route points | Photon, OSRM, OpenFreeMap |
| Phone linked to PC | sealed messages | public relays that only see encrypted data, then a direct connection |
| Share link | the conversation or artifact you share | Fabro's share storage, until you delete the link |
| Update check | the version number | GitHub |

## Web search
Fabro installs its own search engine, **SearXNG**, in the background at the first search, and uses DuckDuckGo until then. You can choose the engines, the adult filter, or point Fabro to your own instance in Settings → Web search.

## Delete everything
Delete a conversation from its menu, a profile from the profile settings, or uninstall Fabro and delete its data folder. Details in [Help](help.html).
