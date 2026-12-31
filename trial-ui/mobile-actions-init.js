import {installMobileDesign} from './mobile-design.js';
import {mobileProfilesP1} from './mobile-profiles-p1.js';
import {mobileProfilesP2} from './mobile-profiles-p2.js';
import {mobileProfilesP3} from './mobile-profiles-p3.js';
import {installMobileActions} from './mobile-actions.js';
import {installMobileShell} from './mobile-shell.js';
installMobileDesign([...mobileProfilesP1,...mobileProfilesP2,...mobileProfilesP3]);
installMobileActions();
installMobileShell();
