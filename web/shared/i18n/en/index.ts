// English dictionary, the source every other locale follows.
import common from "./common"
import dashboard from "./dashboard"
import server from "./server"
import site from "./site"

const en = {common, site, dashboard, server}

export type Messages = typeof en
export default en
