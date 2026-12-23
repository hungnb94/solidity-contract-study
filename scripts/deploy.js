import { network } from "hardhat";

const { ethers } = await network.create();
const [alice, bob] = await ethers.getSigners();

const bank = await ethers.deployContract("PiggyBank");   // alice deploy
await bank.waitForDeployment();
console.log("Address:", await bank.getAddress());

const tx = await bank.connect(bob).deposit({ value: ethers.parseEther("1") });
const receipt = await tx.wait();                          // chờ vào block
console.log("Gas used:", receipt.gasUsed);
console.log("Total:", ethers.formatEther(await bank.total()), "ETH");

try {
  await bank.connect(bob).changeOwner(bob.address);
} catch (e) {
  console.log("Bob rejected:", e.message);
}