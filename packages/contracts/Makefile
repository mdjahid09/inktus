# Ink Launchpad — Foundry tasks
# Requires: foundry (forge/cast/anvil), node >= 18, and `npm install` at the repo root (OpenZeppelin).

-include .env
export

INK_SEPOLIA_RPC   := https://rpc-gel-sepolia.inkonchain.com
INK_MAINNET_RPC   := https://rpc-gel.inkonchain.com
SEPOLIA_VERIFIER  := https://explorer-sepolia.inkonchain.com/api/
MAINNET_VERIFIER  := https://explorer.inkonchain.com/api/
DEPLOY_SCRIPT     := script/DeployInkLaunchpad.s.sol:DeployInkLaunchpad

.PHONY: all install build test test-gas coverage fmt snapshot clean anvil deploy-local deploy-sepolia deploy-mainnet verify-sepolia export-abi

all: build

install:
	cd ../.. && npm install

build:
	forge build

test:
	forge test -vvv

test-gas:
	forge test --gas-report

coverage:
	forge coverage --report summary

fmt:
	forge fmt

snapshot:
	forge snapshot

clean:
	forge clean

anvil:
	anvil --chain-id 31337 --block-time 1

# Uses anvil's first default account.
deploy-local:
	PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
	FEE_RECIPIENT=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
	forge script $(DEPLOY_SCRIPT) --rpc-url http://127.0.0.1:8545 --broadcast

deploy-sepolia:
	forge script $(DEPLOY_SCRIPT) \
		--rpc-url $(INK_SEPOLIA_RPC) \
		--broadcast \
		--verify --verifier blockscout --verifier-url $(SEPOLIA_VERIFIER) \
		-vvvv

deploy-mainnet:
	forge script $(DEPLOY_SCRIPT) \
		--rpc-url $(INK_MAINNET_RPC) \
		--broadcast \
		--verify --verifier blockscout --verifier-url $(MAINNET_VERIFIER) \
		-vvvv

# Re-verify an already deployed contract: make verify-sepolia ADDRESS=0x... CONTRACT=src/InkLaunchpad.sol:InkLaunchpad
verify-sepolia:
	forge verify-contract $(ADDRESS) $(CONTRACT) --chain-id 763373 \
		--verifier blockscout --verifier-url $(SEPOLIA_VERIFIER) --guess-constructor-args --rpc-url $(INK_SEPOLIA_RPC)

export-abi: build
	node script/export-abi.mjs
