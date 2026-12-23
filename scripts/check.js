import { network } from "hardhat";

const { ethers } = await network.create();
const [alice, bob] = await ethers.getSigners();
const bank = await ethers.deployContract("PiggyBank");
const eth = ethers.parseEther;

await (await bank.connect(alice).deposit({ value: eth("5") })).wait();
await (await bank.connect(bob).deposit({ value: eth("1") })).wait();
await (await bank.connect(bob).withdraw(eth("0.4"))).wait();

console.log("Bob còn 0.6:", (await bank.balances(bob.address)) === eth("0.6"));
console.log("Két còn 5.6:", (await bank.total()) === eth("5.6"));

try {
  await (await bank.connect(bob).withdraw(eth("2"))).wait();
  console.log("SAI: Bob rút được tiền của Alice!");
} catch (e) {
  console.log("Bob rút quá bị chặn:", e.message);
}