export const send = async (transaction) => (await transaction).wait();

export function createDeployer(ethers, owner) {
  return async (name, args = []) => {
    const contract = await ethers.deployContract(name, args, owner);
    await contract.waitForDeployment();
    return contract;
  };
}
