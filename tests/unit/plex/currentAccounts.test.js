// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { parseCurrentAccountIds, parsePictures } from '../../../src/js/plex/currentAccounts.js';

const THIS = 'server-a';

const xml = (users) => `<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" identifier="com.plexapp.plugins.myplex" machineIdentifier="x" totalSize="${users.length}" size="${users.length}">
${users.join('\n')}
</MediaContainer>`;

describe('parseCurrentAccountIds', () => {
  it('keeps friends this server is shared with, and the owner', () => {
    const ids = parseCurrentAccountIds(
      xml([
        `<User id="22" title="alice" username="alice" home="0">
           <Server id="1" serverId="9" machineIdentifier="${THIS}" name="Mine" owned="1" pending="0"/>
         </User>`,
        `<User id="33" title="bob" username="bob" home="0">
           <Server id="2" serverId="8" machineIdentifier="server-b" name="Other" owned="1" pending="0"/>
         </User>`,
        `<User id="44" title="carol" username="carol" home="0"></User>`,
      ]),
      THIS,
    );
    expect([...ids].sort()).toEqual(['1', '22']);
  });

  it('keeps Plex Home members even without a Server entry', () => {
    const ids = parseCurrentAccountIds(
      xml([`<User id="55" title="Kid" home="1" restricted="1"/>`]),
      THIS,
    );
    expect(ids.has('55')).toBe(true);
  });

  it('leaves out invites that are still pending', () => {
    const ids = parseCurrentAccountIds(
      xml([`<User id="66" title="dave"><Server machineIdentifier="${THIS}" pending="1"/></User>`]),
      THIS,
    );
    expect(ids.has('66')).toBe(false);
  });

  it('returns only the owner when nobody else has access', () => {
    expect([...parseCurrentAccountIds(xml([]), THIS)]).toEqual(['1']);
  });

  it('returns null for an answer it cannot read', () => {
    expect(parseCurrentAccountIds('', THIS)).toBeNull();
    expect(parseCurrentAccountIds('<html><body>Error</body></html>', THIS)).toBeNull();
    expect(parseCurrentAccountIds('{"users": []}', THIS)).toBeNull();
    expect(parseCurrentAccountIds('<MediaContainer><User', THIS)).toBeNull();
    expect(parseCurrentAccountIds(xml([]), '')).toBeNull();
  });
});

describe('parsePictures', () => {
  it('lists the people who have a picture', () => {
    const people = parsePictures(
      xml([
        '<User id="5" title="Kid" restricted="1" thumb="https://plex.tv/users/abc/avatar?c=1"/>',
        '<User id="6" title="Guest" thumb=""/>',
        '<User id="7" username="bob" thumb="https://plex.tv/users/def/avatar"/>',
      ]),
    );
    expect(people).toEqual([
      { id: '5', name: 'Kid', thumb: 'https://plex.tv/users/abc/avatar?c=1' },
      { id: '7', name: 'bob', thumb: 'https://plex.tv/users/def/avatar' },
    ]);
  });

  it('is empty for an answer it cannot read', () => {
    expect(parsePictures('')).toEqual([]);
    expect(parsePictures('nonsense')).toEqual([]);
  });
});
