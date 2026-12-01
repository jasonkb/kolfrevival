// the one sign with words on it, on Kolf's intro on katz-brown.com (behind New
// Game, its ball going round and round), in Kolf's sign HTML. A sign's words
// start right at its top edge, so a short blank line first, for as much room
// above them as below
export const CONTACT = '<font size="1"><br></font><small><center>get in touch ✨<br>510 501 6227<br>1113 W Fireweed Ln #702<br>Anchorage, AK 99503</center></small>';

// below KOLF, clear of where the intro's ball goes round, and of the bridge
export const INTRO_SIGN = ['[1-sign@222,187|99]', `Comment=${CONTACT}`, 'botWallVisible=false', 'height=70', 'leftWallVisible=false', 'rightWallVisible=false', 'topWallVisible=false', 'width=152', ''].join('\n');
