import { network } from "hardhat";

import { deploymentPath } from "./lib/deployments.js";
import { upgradeCouponDistributor } from "./lib/upgrade-coupon.js";

const connection = await network.create();
try {
  const { upgraded, address } = await upgradeCouponDistributor({
    connection,
    deploymentFile: deploymentPath(connection.networkName),
  });
  console.log(upgraded ? `Upgraded ${address} to V2` : `${address} is already V2`);
} finally {
  await connection.close();
}
