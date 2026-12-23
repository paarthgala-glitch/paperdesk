// Local use needs no pairing. Hosted APIs use a private access link, not an account.
import { getApiKey } from "./workspace";
export const getAccessToken = async (): Promise<string | null> => getApiKey();
