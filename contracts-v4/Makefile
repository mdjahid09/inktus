-include .env
export

INK_SEPOLIA_RPC   := https://rpc-gel-sepolia.inkonchain.com
INK_MAINNET_RPC   := https://rpc-gel.inkonchain.com
SEPOLIA_VERIFIER  := https://explorer-sepolia.inkonchain.com/api/
MAINNET_VERIFIER  := https://explorer.inkonchain.com/api/
DEPLOY_SCRIPT     := script/DeployInktusV4.s.sol:DeployInktusV4

.PHONY: build test test-gas fmt clean deploy-sepolia deploy-mainnet

build:
	forge build

test:
	forge test -vvv

test-gas:
	forge test --gas-report

fmt:
	forge fmt

clean:
	forge clean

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
