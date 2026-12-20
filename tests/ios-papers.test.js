// Types the official answer keys of the past practical papers, block by block, as a contestant would.
// Only genuine mistakes of the keys may be refused. One block per line: device, then its commands, separated by "|".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNetwork } from '../src/ios/index.js'
import { parseIfName } from '../src/ios/grammar.js'

const KEYS = {
  '2024 județeană': `
Router_Split1|en|conf t|hostname Router_Split1|no ip domain-lookup|exit|wr|exit
Router_Split2|en|conf t|hostname Router_Split2|no ip domain-lookup|exit|wr|exit
Router_Bank|en|conf t|hostname Router_Bank|no ip domain-lookup|exit|wr|exit
Router_Server|en|conf t|hostname Router_Server|no ip domain-lookup|exit|wr|exit
Router_Split1|en|conf t|int Se0/1/1|ip add 122.230.3.66 255.255.255.252|no sh|int Se0/1/0|ip add 122.230.3.73 255.255.255.252|no sh|exit|exit|wr|exit
Router_Split2|en|conf t|int Se0/2/0|ip add 122.230.3.70 255.255.255.252|no sh|int Se0/1/1|ip add 122.230.3.77 255.255.255.252|no sh|exit|exit|wr|exit
Router_Bank|en|conf t|int Se0/2/0|ip add 122.230.3.69 255.255.255.252|no sh|int Se0/1/1|ip add 122.230.3.65 255.255.255.252|no sh|exit|exit|wr|exit
Router_Server|en|conf t|int Se0/1/1|ip add 122.230.3.78 255.255.255.252|no sh|int Se0/1/0|ip add 122.230.3.74 255.255.255.252|no sh|int Gig0/0/0|ip add 122.230.0.1 255.255.254.0|no sh|exit|exit|wr|exit
SW_Split1|en|conf t|int range fa0/1-3|sw mode tr|vlan 101|name HR|vlan 202|name PR|exit|exit|wr|exit
SW_Split4|en|conf t|int fa0/1|sw mode tr|int fa0/2|sw mode acc|sw acc vlan 101|int fa0/3|sw mode acc|sw acc vlan 202|vlan 101|name HR|vlan 202|name PR|exit|exit|wr|exit
SW_Split6|en|conf t|int fa0/1|sw mode tr|int fa0/3|sw mode acc|sw acc vlan 101|int fa0/2|sw mode acc|sw acc vlan 202|vlan 101|name HR|vlan 202|name PR|exit|exit|wr|exit
Router_Bank|en|conf t|int Gig0/0/0.101|encapsulation dot1q 101|ip add 122.230.3.1 255.255.255.192|int Gig0/0/0.202|encapsulation dot1q 202|ip add 122.230.2.1 255.255.255.0|int Gig0/0/0|no sh|exit|exit|wr|exit
Router_Bank|en|conf t|ip dhcp pool HR|network 122.230.3.0 255.255.255.192|default-router 122.230.3.1|ip dhcp excluded-address 122.230.3.1|ip dhcp pool PR|network 122.230.2.0 255.255.255.0|default-router 122.230.2.1|ip dhcp excluded-address 122.230.2.1|exit|exit|wr|exit
SW3|en|conf t|int range fa0/1-4|sw mode tr|channel-group 5 mode desirable|exit|exit|wr|exit
Router_Split1|en|conf t|router ospf 1|router-id 1.1.1.1|network 122.230.3.64 0.0.0.3 area 0|network 122.230.3.72 0.0.0.3 area 0|exit|exit|wr|exit
Router_Bank|en|conf t|router ospf 1|router-id 2.2.2.2|network 122.230.3.64 0.0.0.3 area 0|network 122.230.3.68 0.0.0.3 area 0|network 122.230.2.0 0.0.0.255 area 0|network 122.230.3.0 0.0.0.63 area 0|exit|exit|wr|exit
Router_Split2|en|conf t|router ospf 1|router-id 3.3.3.3|network 122.230.3.68 0.0.0.3 area 0|network 122.230.3.76 0.0.0.3 area 0|exit|exit|wr|exit
Router_Server|en|conf t|router ospf 1|router-id 4.4.4.4|network 122.230.3.72 0.0.0.3 area 0|network 122.230.3.76 0.0.0.3 area 0|network 122.230.0.0 0.0.1.255 area 0|exit|exit|wr|exit
Router_Bank|en|conf t|int Se0/2/0|ip ospf hello-interval 11|ip ospf dead-interval 33|int Se0/1/1|ip ospf hello-interval 11|ip ospf dead-interval 33|exit|exit|wr|exit
Router_Server|en|conf t|int Se0/1/1|ip ospf hello-interval 11|ip ospf dead-interval 33|int Se0/1/0|ip ospf hello-interval 11|ip ospf dead-interval 33|exit|exit|wr|exit
Router_Split2|en|conf t|int Se0/1/1|ip ospf hello-interval 11|ip ospf dead-interval 33|int Se0/2/0|ip ospf hello-interval 11|ip ospf dead-interval 33|exit|exit|wr|exit
Router_Server|en|conf t|access-list 100 deny tcp any host 122.230.0.2 eq 22|access-list 100 deny tcp any host 122.230.0.2 eq 23|access-list 100 permit any any|int Se0/1/1|ip access-group 100 in|int Se0/1/0|ip access-group 100 in|exit|exit|wr|exit`,
  '2024 națională': `
X|en|configure terminal|vlan 15|name Corp_D|vlan 30|name Corp_C|vlan 45|name Corp_B|vlan 60|name Corp_A|exit|do write|exit|exit
Switch_C|enable|configure terminal|int range fa0/1-2|switchport mode trunk|switchport trunk allowed vlan 15,30,45,60|switchport trunk native vlan 99|exit|int fa0/3|switchport mode access|switchport access vlan 45|int range fa0/4-24|switchport mode access|switchport access vlan 101|shutdown|int range gig0/1-2|switchport mode access|switchport access vlan 101|shutdown|exit|do write|exit|exit
Switch_C|enable|configure terminal|int range fa0/1-3|switchport mode trunk|switchport trunk allowed vlan 15,30,45,60|switchport trunk native vlan 99|exit|int range fa0/4-10|switchport mode access|switchport access vlan 30|int range fa0/11-24|switchport mode access|switchport access vlan 101|shutdown|int range gig0/1-2|switchport mode access|switchport access vlan 101|shutdown|exit|do write|exit|exit
Switch_D|enable|configure terminal|int range fa0/1-3|switchport mode trunk|switchport trunk allowed vlan 15,30,45,60|switchport trunk native vlan 99|exit|int range fa0/4-10|switchport mode access|switchport access vlan 15|int range fa0/11-24|switchport mode access|switchport access vlan 101|shutdown|int range gig0/1-2|switchport mode access|switchport access vlan 101|shutdown|exit|do write|exit|exit
Split_Layer2.2_Research|en|conf t|vlan 15|name Corp_D|vlan 30|name Corp_C|vlan 45|name Corp_B|vlan 60|name Corp_A|int range gig1/0/1-5|switchport mode trunk|switchport trunk allowed vlan 15,30,45,60|switchport trunk native vlan 99|no sh|int range gig1/0/6-24|switchport mode access|switchport access vlan 101|shutdown|int range gig1/1/1-4|switchport mode access|switchport access vlan 101|shutdown|exit|do write|exit
Split_Layer1_Research|en|conf t|vlan 15|name Corp_D|vlan 30|name Corp_C|vlan 45|name Corp_B|vlan 60|name Corp_A|int range gig1/0/2-3|switchport mode trunk|switchport trunk allowed vlan 15,30,45,60|switchport trunk native vlan 99|no sh|int range gig1/0/4-24|switchport mode access|switchport access vlan 101|shutdown|int range gig1/1/1-4|switchport mode access|switchport access vlan 101|shutdown|exit|do write|exit
Split_Layer1_Research|en|conf t|int vlan 15|ip add 10.121.0.126 255.255.255.128|no sh|int vlan 30|ip add 10.121.0.190 255.255.255.192|no sh|int vlan 45|ip add 10.121.0.206 255.255.255.240|no sh|int vlan 60|ip add 10.121.0.222 255.255.255.240|no sh|exit|ip routing|int gig1/0/1|no sw|ip add 10.120.0.2 255.255.255.0|exit|ip dhcp pool Corp_D|network 10.121.0.0 255.255.255.128|default-router 10.121.0.126|domain-name ResearchCluj|exit|ip dhcp excluded-address 10.121.0.126|ip dhcp pool Corp_C|network 10.121.0.128 255.255.255.192|default-router 10.121.0.190|domain-name ResearchCluj|exit|ip dhcp excluded-address 10.121.0.190|ip dhcp pool Corp_B|network 10.121.0.192 255.255.255.240|default-router 10.121.0.206|domain-name ResearchCluj|exit|ip dhcp excluded-address 10.121.0.206|ip dhcp pool Corp_A|network 10.121.0.208 255.255.255.240|default-router 10.121.0.222|domain-name ResearchCluj|exit|ip dhcp excluded-address 10.121.0.222|do write|exit|exit
Split_Layer2.1_Research|enable|configure terminal|ip dhcp snooping|ip dhcp snooping vlan 15,30,45,60|int range gig1/0/1-5|ip dhcp snooping trust|ip dhcp snooping limit rate 40|exit|do write|exit|exit
Switch_B|enable|configure terminal|ip dhcp snooping|ip dhcp snooping vlan 15,30,45,60|int range fa0/1-2|ip dhcp snooping trust|ip dhcp snooping limit rate 40|do write|exit|exit
Switch_D|enable|configure terminal|ip dhcp snooping|ip dhcp snooping vlan 15,30,45,60|int range fa0/1-3|ip dhcp snooping trust|ip dhcp snooping limit rate 40|do write|exit|exit
Small_Office|enable|configure terminal|int range fa0/2-3|switchport port-security|switchport port-security mac-address sticky|switchport port-security maximum 2|switchport port-security violation restrict|exit|int fa0/1|switchport port-security|switchport port-security mac-address sticky|switchport port-security maximum 3|switchport port-security violation protect|do write|exit
CoreSW1|en|conf t|int range gig1/0/2-3|speed 1000|channel-group 1 mode desirable|int range gig1/0/5-6|speed 1000|int range gig1/0/7-8|speed 1000|channel-group 2 mode desirable|do write|exit|exit
CoreSW2|en|conf t|int range gig1/0/2-3|speed 1000|channel-group 1 mode auto|exit|no int po3|int range gig1/0/5-6|speed 1000|no sh|channel-group 3 mode active|int range gig1/0/7-8|speed 1000|channel-group 2 mode desirable|do write|exit|exit
CoreSW3|en|conf t|int range gig1/0/2-3|speed 1000|channel-group 1 mode desirable|exit|no int po3|int range gig1/0/5-6|speed 1000|no sh|int range gig1/0/7-8|speed 1000|channel-group 2 mode auto|do write|exit|exit
CoreSW4|en|conf t|int range gig1/0/2-3|speed 1000|channel-group 1 mode auto|exit|no int po3|int range gig1/0/5-6|speed 1000|channel-group 3 mode passive|no sh|int range gig1/0/7-8|speed 1000|channel-group 2 mode auto|do write|exit|exit
Cluj_Gateway|en|conf t|int gig0/0/0|ip nat inside|exit|access-list 1 permit 10.121.0.0 0.0.0.255|int se0/1/0|ip nat outside|int se0/1/1|ip nat outside|exit|ip nat inside source list 1 interface se0/1/0 overload|int gig0/0/1|ip nat inside|exit|access-list 10 permit 10.120.4.0 0.0.1.255|ip nat pool Datacenter1-IP-Pool 141.197.26.1 141.197.26.254 netmask 255.255.255.0|ip nat inside source list 10 pool Datacenter1-IP-Pool|do write|exit
Timisoara_Gateway|en|conf t|int gig0/0/1.140|ip nat inside|int gig0/0/1.145|ip nat inside|int se0/1/1|ip nat outside|int se0/1/0|ip nat outside|exit|ip nat inside source static 10.1.15.130 77.232.196.1|ip nat inside source static 10.1.15.131 77.232.196.2|ip nat inside source static 10.1.15.132 77.232.196.3|ip nat pool Datacenter2-IP-Pool 155.190.63.1 155.190.63.6 netmask 255.255.255.248|int gig0/0/0|ip nat inside|exit|access-list 10 permit 10.100.0.0 0.0.1.255|ip nat inside source list 10 pool Datacenter2-IP-Pool overload|access-list 1 permit 10.1.15.0 0.0.0.127|ip nat pool Small-Office-IP-Pool 77.232.196.4 77.232.196.6 netmask 255.255.255.248|ip nat inside source list 1 pool Small-Office-IP-Pool overload|do write|exit
Hub|en|conf t|int gig0/0/1|ip nat inside|int se0/1/0|ip nat outside|int se0/1/1|ip nat outside|exit|access-list 1 permit 10.100.98.0 0.0.1.255|ip nat pool Unmapped-Datacenter-IP-Pool 185.100.84.1 185.100.84.6 netmask 255.255.255.248|ip nat inside source list 1 pool Unmapped-Datacenter-IP-Pool overload|do write|exit
Buzau_Gateway|en|conf t|int gig0/0/0|ip nat inside|int se0/1/0|ip nat outside|int se0/1/1|ip nat outside|exit|ip nat pool Datacenter3-IP-Pool 195.78.88.1 195.78.88.254 netmask 255.255.255.0|access-list 1 permit 192.168.120.0 0.0.0.255|ip nat inside source list 1 pool Datacenter3-IP-Pool overload|do write|exit
Cluj_Gateway|en|conf t|router ospf 100|network 141.197.26.0 0.0.0.255 area 0|exit|int range gig0/0/0-1|ip ospf 100 area 0|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|do write|exit
Timisoara_Gateway|en|conf t|router ospf 100|network 77.232.196.0 0.0.0.7 area 0|network 10.100.0.0 0.0.1.255 area 0|exit|int gig0/0/1.140|ip ospf 100 area 0|int gig0/0/1.145|ip ospf 100 area 0|int gig0/0/0|ip ospf 100 area 0|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0
Hubedge4|en|conf t|router ospf 100|exit|int gig0/0/0|ip ospf 100 area 0|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|router ospf 100|router-id 4.4.4.4|exit|int gig0/0/0|ip ospf priority 0|ip ospf hello-interval 20|ip ospf dead-interval 60
HubEdge1|en|conf t|router ospf 100|exit|int gig0/0/0|ip ospf 100 area 0|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|router ospf 100|router-id 1.1.1.1|int gig0/0/0|ip ospf priority 255|ip ospf hello-interval 20|ip ospf dead-interval 60|exit
HubEdge3|en|conf t|router ospf 100|router-id 3.3.3.3|int gig0/0/0|ip ospf 100 area 0|ip ospf priority 0|ip ospf hello-interval 20|ip ospf dead-interval 60|exit|do write|do sh hi|int se0/1/0|ip ospf 100|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|exit
HubEdge2|en|conf t|ip route 0.0.0.0 0.0.0.0 10.100.100.2|router ospf 100|default-information originate|router-id 2.2.2.2|int gig0/0/0|ip ospf 100 area 0|ip ospf hello-interval 20|ip ospf dead-interval 60|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|exit|do write|do sh hi
Pitest|en|conf t|router ospf 100|exit|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0|exit
Buzau|en|conf t|router ospf 100|network 195.78.88.0 0.0.0.255 area 0|int se0/1/0|ip ospf 100 area 0|int se0/1/1|ip ospf 100 area 0
Split_Router_Layer1|en|conf t|ipv6 unicast-routing|int Gig0/0/1|ipv6 address fe80::1 link-local|ipv6 add 2001:db8:acad:66::1/64|no sh|exit|ipv6 dhcp pool Split_Layer1|dns-server 2001:db8:acad:66::254|domain-name acadnet2024.com|int gig0/0/1|ipv6 nd other-config-flag|ipv6 dhcp server Split_Layer1|exit|exit|wr|exit
Split_Router_Layer2|en|conf t|ipv6 unicast-routing|ipv6 dhcp pool Split_Layer2|address prefix 2001:db8:acad:67::/64|dns-server 2001:db8:acad:67::255|domain-name acadnet2024.com|exit|int gig0/0/1|ipv6 address fe80::1 link-local|ipv6 address 2001:db8:acad:67::1/64|ipv6 dhcp server Split_Layer2|ipv6 nd managed-config-flag|no sh|exit|exit|wr|exit
Split_Router_Layer2|en|conf t|ipv6 unicast-routing|ipv6 route 2001:DB8:ACAD:66::/64 2001:DB8:ACAD:64::2|ipv6 route 2001:DB8:ACAD:67::/64 2001:DB8:ACAD:65::2|do write|exit|exit|exit
Split_Router_Layer2|en|conf t|ipv6 route 2001:DB8:ACAD:66::/64 2001:DB8:ACAD:65::1|do write|exit|exit|exit
Split_Router_Layer1|en|conf t|ipv6 route 2001:DB8:ACAD:67::/64 2001:DB8:ACAD:64::1|do write|exit|exit|exit`,
  '2025 județeană': `
Router_Marvel1|en|conf t|hostname Router_Marvel1|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Marvel2|en|conf t|hostname Router_Marvel2|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Disney1|en|conf t|hostname Router_Disney1|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Disney2|en|conf t|hostname Router_Disney2|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Pixar|en|conf t|hostname Router_Pixar|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Rapunzel|en|conf t|hostname Router_Rapunzel|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Jasmin|en|conf t|hostname Router_Jasmin|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Aurora|en|conf t|hostname Router_Aurora|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Cars|en|conf t|hostname Router_Cars|banner motd #ACADNET2025#|no ip domain-lookup|exit|write|exit
Router_Rapunzel|en|conf t|int Gig0/0|ip add 145.96.5.1 255.255.255.128|no sh|exit|int Se0/3/0|ip add 145.96.6.182 255.255.255.252|no sh|exit|int Se0/3/1|ip add 145.96.6.193 255.255.255.252|no sh|exit|exit|write|exit
Router_Jasmin|en|conf t|int Gig0/0|ip add 145.96.5.129 255.255.255.128|no sh|exit|int Se0/3/0|ip add 145.96.6.194 255.255.255.252|no sh|exit|int Se0/3/1|ip add 145.96.6.197 255.255.255.252|no sh|exit|int Se0/2/0|ip add 145.96.6.186 255.255.255.252|no sh|exit|exit|write|exit
Router_Aurora|en|conf t|int Gig0/0|ip add 145.96.4.1 255.255.255.0|no sh|exit|int Se0/3/0|ip add 145.96.6.190 255.255.255.252|no sh|exit|int Se0/3/1|ip add 145.96.6.198 255.255.255.252|no sh|exit|exit|write|exit
Router_Disney1|en|conf t|int Se0/0/1|ip add 145.96.6.177 255.255.255.252|no sh|exit|int Se0/2/1|ip add 145.96.6.185 255.255.255.252|no sh|exit|int Se0/3/1|ip add 145.96.6.189 255.255.255.252|no sh|exit|int Se0/3/0|ip add 145.96.6.181 255.255.255.252|no sh|exit|exit|write|exit
Router_Cars|en|conf t|int Gig0/0|ip add 145.96.0.1 255.255.252.0|no sh|int Se0/3/0|ip add 145.96.6.201 255.255.255.252|no sh|exit|exit|write|exite
Router_Pixar|en|conf t|int Se0/3/0|ip add 145.96.6.202 255.255.255.252|no sh|int Se0/1/1|ip add 145.96.6.174 255.255.255.252|no sh|int Se0/3/1|ip add 145.96.6.170 255.255.255.252|no sh|exit|exit|write|exit
Router_Disney2|en|conf t|int Se0/2/0|ip add 145.96.6.178 255.255.255.252|no sh|int Se0/1/0|ip add 145.96.6.173 255.255.255.252|no sh|int Se0/1/1|ip add 145.96.6.166 255.255.255.252|no sh|exit|exit|write|exit
Router_Marvel2|en|conf t|int Se0/0/1|ip add 145.96.6.165 255.255.255.252|no sh|int Se0/3/0|ip add 145.96.6.169 255.255.255.252|no sh|int Se0/0/0|ip add 145.96.6.162 255.255.255.252|no sh|exit|exit|write|exit
Router_Marvel1|en|conf t|int Se0/0/0|ip add 145.96.6.161 255.255.255.252|no sh|exit|exit|write|exit
SW_Marvel1|en|conf t|vlan 10|name Deadpool|vlan 20|name Wolverine|vlan 30|name Hulk|exit|int range Fa0/1 - 3|sw mo tr|exit|exit|write|exit
SW_Marvel3|en|conf t|vlan 10|name Deadpool|vlan 20|name Wolverine|vlan 30|name Hulk|exit|int range Fa0/4 - 5|sw mo tr|int range Fa0/1 - 3|sw mo acc|int Fa0/1|sw acc vlan 10|int Fa0/2|sw acc vlan 20|int Fa0/3|sw acc vlan 30|exit|exit|write|exit
SW_Marvel5|en|conf t|vlan 10|name Deadpool|vlan 20|name Wolverine|vlan 30|name Hulk|exit|int Fa0/1|sw mo tr|int range Fa0/4 - 6|sw mo acc|int Fa0/6|sw acc vlan 10|int Fa0/5|sw acc vlan 20|int Fa0/4|sw acc vlan 30|exit|exit|write|exit
Router_Marvel1|en|conf t|int Gig0/0.10|encapsulation dot1q 10|ip add 145.96.6.129 255.255.255.224|int Gig0/0.20|encapsulation dot1q 20|ip add 145.96.6.1 255.255.255.192|int Gig0/0.30|encapsulation dot1q 30|ip add 145.96.6.65 255.255.255.192|int Gig0/0|no sh|ex|ex|write|ex
Router_Marvel1|en|conf t|ip dhcp excluded-address 145.96.6.129|ip dhcp pool Deadpool|network 145.96.6.128 255.255.255.224|default-router 145.96.6.129|ip dhcp excluded-address 145.96.6.1|ip dhcp pool Wolverine|network 145.96.6.0 255.255.255.192|default-router 145.96.6.1|ip dhcp excluded-address 145.96.6.65|ip dhcp pool Hulk|network 145.96.6.64 255.255.255.192|default-router 145.96.6.65|ex|ex|write|ex
SW_Cars1|en|conf t|int range Fa0/1 - 3|switchport mode trunk|channel-group 1 mode desirable|int range Fa0/8 - 10|switchport mode trunk|channel-group 2 mode desirable|ex|ex|write|ex
SW_Cars2|en|conf t|int range Fa0/1 - 3|switchport mode trunk|channel-group 1 mode desirable|int range Fa0/4 - 6|switchport mode trunk|channel-group 3 mode active|ex|ex|write|ex
SW_Cars3|en|conf t|int range Fa0/4 - 6|switchport mode trunk|channel-group 3 mode active|int range Fa0/8 - 10|switchport mode trunk|channel-group 2 mode desirable|ex|ex|write|ex
Router_Cars|en|conf t|router ospf 25|router-id 9.9.9.9|network 145.96.0.0 0.0.3.255 area 0|network 145.96.6.200 0.0.0.3 area 0|ex|ex|write|ex
Router_Pixar|en|conf t|router ospf 25|router-id 8.8.8.8|network 145.96.6.172 0.0.0.3 area 0|network 145.96.6.168 0.0.0.3 area 0|network 145.96.6.200 0.0.0.3 area 0|ex|ex|write|ex
Router_Disney2|en|conf t|router ospf 25|router-id 3.3.3.3|network 145.96.6.172 0.0.0.3 area 0|network 145.96.6.164 0.0.0.3 area 0|network 145.96.6.176 0.0.0.3 area 0|ex|ex|write|ex
Router_Disney1|en|conf t|router ospf 25|router-id 4.4.4.4|network 145.96.6.180 0.0.0.3 area 0|network 145.96.6.184 0.0.0.3 area 0|network 145.96.6.188 0.0.0.3 area 0|network 145.96.6.176 0.0.0.3 area 0|ex|ex|write|ex
Router_Rapunzel|en|conf t|router ospf 25|router-id 5.5.5.5|network 145.96.6.180 0.0.0.3 area 0|network 145.96.6.192 0.0.0.3 area 0|network 145.96.5.0 0.0.0.127 area 0|ex|ex|write|ex
Router_Jasmin|en|conf t|router ospf 25|router-id 6.6.6.6|network 145.96.6.184 0.0.0.3 area 0|network 145.96.6.192 0.0.0.3 area 0|network 145.96.6.196 0.0.0.3 area 0|network 145.96.5.128 0.0.0.127 area 0|ex|ex|write|ex
Router_Aurora|en|conf t|router ospf 25|router-id 7.7.7.7|network 145.96.6.188 0.0.0.3 area 0|network 145.96.6.196 0.0.0.3 area 0|network 145.96.4.0 0.0.0.255 area 0|ex|ex|write|ex
Router_Marvel2|en|conf t|router ospf 25|router-id 2.2.2.2|network 145.96.6.164 0.0.0.3 area 0|network 145.96.6.168 0.0.0.3 area 0|network 145.96.6.160 0.0.0.3 area 0|ex|ex|write|ex
Router_Marvel1|en|conf t|router ospf 25|router-id 1.1.1.1|network 145.96.6.0 0.0.0.63 area 0|network 145.96.6.64 0.0.0.63 area 0|network 145.96.6.128 0.0.0.31 area 0|network 145.96.6.160 0.0.0.3 area 0|ex|ex|write|ex
Router_Marvel1|en|conf t|ip access-list extended Block-Marvel-to-Disney|10 deny icmp 145.96.6.128 0.0.0.31 145.96.5.0 0.0.0.127|20 deny icmp 145.96.6.0 0.0.0.63 145.96.5.128 0.0.0.127|30 deny icmp 145.96.6.64 0.0.0.63 145.96.4.0 0.0.0.255|100 permit icmp any any|110 permit ip any any|int Se0/0/0|ip access-group Block-Marvel-to-Disney out|ex|ex|write|ex
Router_Cars|en|conf t|ip domain-name ACADNET2025|crypto key generate rsa general-keys modulus 1024|username elev password ACAD25|ip ssh version 2|line vty 0 4|transport input ssh|login local|exit|exit|write|exit`,
  '2025 națională': `
GPU_SW1|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|exit|int range fa0/1, fa0/3, fa0/6|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range fa0/2, fa0/4 - 5, fa0/7 - 24, gig0/1 - 2|sw mo acc|sw acc vlan 999|shutdown|exit|exit|write|exit
GPU_SW2|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|exit|int fa0/6|sw mo acc|sw acc vlan 101|int range fa0/1 - 5|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range fa0/7 - 24, gig0/1 - 2|sw mo acc|sw acc vlan 999|shutdown|exit|exit|write|exit
GPU_SW3|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|exit|int fa0/7|sw mo acc|sw acc vlan 202|int range fa0/5 - 6|sw mo acc|sw acc vlan 303|int range fa0/1 - 4|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range fa0/8 - 24, gig0/1 - 2|sw mo acc|sw acc vlan 999|shutdown|exit|exit|write|exit
GPU_SW4|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|exit|int fa0/3|sw mo acc|sw acc vlan 101|int fa0/5|sw mo acc|sw acc vlan 202|int range fa0/1 - 2, fa0/4|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range fa0/6 - 24, gig0/1 - 2|sw mo acc|sw acc vlan 999|shutdown|exit|exit|write|exit
GPU_SW5|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|exit|int fa0/3|sw mo acc|sw acc vlan 101|int fa0/4|sw mo acc|sw acc vlan 202|int fa0/5|sw mo acc|sw acc vlan 303|int fa0/6|sw mo acc|sw acc vlan 808|int range fa0/1 - 2|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range fa0/7 - 24, gig0/1 - 2|sw mo acc|sw acc vlan 999|shutdown|exit|exit|write|exit
GPU_Gateway|en|conf t|vlan 101|name Corp_A|vlan 202|name Corp_B|vlan 303|name Corp_C|vlan 808|name Management|int gig1/0/2|sw mo tr|sw tr native vlan 99|sw tr all vlan 101,202,303,808|int range gig1/0/3 - 24, gig1/1/1 - 4|sw mo acc|sw acc vlan 999|shutdown|exit|int vlan 101|ip add 10.169.0.126 255.255.255.128|no sh|int vlan 202|ip add 10.169.0.190 255.255.255.192|no sh|int vlan 303|ip add 10.169.0.206 255.255.255.240|no sh|int vlan 808|ip add 10.169.0.222 255.255.255.240|no sh|exit|ip routing|int gig1/0/1|ip address dhcp|no shutdown|exit|ip route 0.0.0.0 0.0.0.0 70.70.70.1|exit|write|exit
GPU_Gateway|en|conf t|int vlan 101|ip helper-address 10.169.0.1|int vlan 202|ip helper-address 10.169.0.1|int vlan 303|ip helper-address 10.169.0.1|int vlan 808|ip helper-address 10.169.0.1|exit|exit|write|exit
MathResearch_Gateway|en|conf t|vtp mode server|vtp version 2|vtp domain nvidia.math.vtp.mng|vtp password nvidia2025|exit|write|exit
Math_Switch1|en|conf t|vtp mode client|vtp version 2|vtp domain nvidia.math.vtp.mng|vtp password nvidia2025|exit|write|exit
SO_Switch2|en|conf t|int range fa0/2 - 4|switchport port-security|switchport port-security maximum 3|switchport port-security mac-address sticky|switchport port-security violation shutdown|exit|exit|write|exit
Distribution_R3|en|conf t|int gig0/0/0|standby 1 ip 60.60.60.1|standby 1 preempt|exit|exit|write|exit
Distribution_R4|en|conf t|int gig0/0/0|no standby 1 priority|standby 1 preempt|exit|exit|write|exit
Core_R1|en|conf t|access-list 10 permit 10.169.0.0 0.0.0.255|ip nat inside source list 10 interface Serial0/1/0 overload|int gig0/0/1|ip nat inside|int Se0/1/0|ip nat outside|int Se0/1/1|ip nat outside|exit|ip nat pool MathematicalResearch-IP-Pool 162.199.26.10 162.199.26.10 netmask 255.255.255.0|access-list 1 permit 192.168.0.0 0.0.7.255|ip nat inside source list 1 pool MathematicalResearch-IP-Pool|int gig0/0/0|ip nat inside|exit|exit|write|exit
Core_R2|en|conf t|ip nat inside source static 10.10.15.132 77.232.196.1|ip nat inside source static 10.10.15.130 77.232.196.2|ip nat inside source static 10.10.15.131 77.232.196.3|int gig0/0/0.689|ip nat inside|int gig0/0/0.968|ip nat inside|int Se0/1/1|ip nat outside|int Se0/1/0|ip nat outside|exit|ip nat pool SmallOffice-IP-Pool 77.232.196.4 77.232.196.6 netmask 255.255.255.248|access-list 10 permit 10.10.15.0 0.0.0.127|ip nat inside source list 10 pool SmallOffice-IP-Pool overload|exit|write|exit
Distribution_R3|en|conf t|ip nat pool AI-Farm-IP-Pool 155.190.63.1 155.190.63.6 netmask 255.255.255.248|access-list 1 permit 192.168.10.0 0.0.0.255|ip nat inside source list 1 pool AI-Farm-IP-Pool overload|int gig0/0/0|ip nat inside|int Se0/1/0|ip nat outside|int Se0/1/1|ip nat outside|exit|ip nat pool Management-Farm-IP-Pool 185.100.84.1 185.100.84.6 netmask 255.255.255.248|access-list 10 permit 10.100.98.0 0.0.1.255|ip nat inside source list 10 pool Management-Farm-IP-Pool overload|int Se0/2/0|ip nat inside|exit|exit|write|exit
Distribution_R4|en|conf t|ip nat pool AI-Farm-IP-Pool 155.190.63.1 155.190.63.6 netmask 255.255.255.248|access-list 1 permit 192.168.10.0 0.0.0.255|ip nat inside source list 1 pool AI-Farm-IP-Pool overload|int gig0/0/0|ip nat inside|int Se0/1/0|ip nat outside|int Se0/1/1|ip nat outside|exit|exit|write|exit
Core_R4|en|conf t|ip route 0.0.0.0 0.0.0.0 Gig0/0/1|router ospf 100|default-information originate|redistribute static subnets|exit|router ospf 100|int Gig0/0/0|ip ospf 100 area 0|int Gig0/0/1|ip ospf 100 area 0|int Se0/1/0|ip ospf 100 area 0|int Se0/1/1|ip ospf 100 area 0|exit|router ospf 100|area 0 authentication message-digest|exit|int Se0/1/0|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|int Se0/1/1|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|exit|exit|write|exit
Core_R1|en|conf t|router ospf 100|router-id 1.1.1.1|network 162.199.26.10 0.0.0.255 area 0|int gig0/0/0|ip ospf 100 area 0|int gig0/0/1|ip ospf 100 area 0|int Se0/1/0|ip ospf 100 area 0|int Se0/1/1|ip ospf 100 area 0|exit|router ospf 100|passive-interface gig0/0/0|passive-interface gig0/0/1|area 0 authentication message-digest|exit|int Se0/1/0|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|int Se0/1/1|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|exit|exit|write|exit
Core_R2|en|conf t|router ospf 100|network 77.232.196.0 0.0.0.7 area 0|router-id 2.2.2.2|int gig0/0/0|ip ospf 100 area 0|int Se0/1/0|ip ospf 100 area 0|int Se0/1/1|ip ospf 100 area 0|exit|router ospf 100|passive-interface gig0/0/0|area 0 authentication message-digest|exit|int Se0/1/0|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|int Se0/1/1|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|exit|exit|write|exit
pentru|en|clear ip ospf process|yes
Core_R3|en|conf t|router ospf 100|int Gig0/0/0|ip ospf 100 area 0|int Se0/1/0|ip ospf 100 area 0|int Se0/1/1|ip ospf 100 area 0|exit|router ospf 100|area 0 authentication message-digest|exit|int Se0/1/0|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|int Se0/1/1|ip ospf message-digest-key 1 md5 nvidiapower|ip ospf authentication message-digest|exit|exit|write|exit
Core_SW1|en|conf t|ip routing|router ospf 100|router-id 3.3.3.3|int port-channel 1|ip ospf 100 area 1|int port-channel 2|ip ospf 100 area 1|int port-channel 6|ip ospf 100 area 1|int gig1/0/5|ip ospf 100 area 0|exit|exit|write|exit
Core_SW2|en|conf t|ip routing|router ospf 100|router-id 4.4.4.4|int gig1/0/5|ip ospf 100 area 0|int port-channel 2|ip ospf 100 area 1|int port-channel 3|ip ospf 100 area 1|int port-channel 5|ip ospf 100 area 1|exit|exit|write|exit
Core_SW3|en|conf t|ip routing|router ospf 100|int gig1/0/24|ip ospf 100 area 1|int port-channel 3|ip ospf 100 area 1|int port-channel 4|ip ospf 100 area 1|int port-channel 6|ip ospf 100 area 1|exit|exit|write|exit
Core_SW4|en|conf t|ip routing|router ospf 100|int gig1/0/24|ip ospf 100 area 1|int port-channel 1|ip ospf 100 area 1|int port-channel 4|ip ospf 100 area 1|int port-channel 5|ip ospf 100 area 1|exit|exit|write|exit
Distribution_R1|en|conf t|router ospf 100|int gig0/0/0|ip ospf 100 area 1|router eigrp 100|eigrp router-id 11.11.11.11|network 172.33.1.0 0.0.0.3|redistribute ospf 100|no auto-summary|router ospf 100|redistribute eigrp 100|exit|exit|write|exit
Distribution_R2|en|conf t|router ospf 100|int gig0/0/0|ip ospf 100 area 1|router eigrp 100|eigrp router-id 22.22.22.22|network 172.33.2.0 0.0.0.3|redistribute ospf 100|no auto-summary|router ospf 100|redistribute eigrp 100|exit|exit|write|exit
Distribution_R3|en|conf t|router eigrp 100|eigrp router-id 33.33.33.33|network 155.190.63.0 0.0.0.7|network 172.33.2.0 0.0.0.3|network 185.100.84.0 0.0.0.7|network 172.33.2.4 0.0.0.3|no auto-summary|exit|exit|write|exit
Distribution_R4|en|conf t|router eigrp 100|eigrp router-id 44.44.44.44|network 185.100.84.0 0.0.0.7|network 172.33.1.0 0.0.0.3|network 172.33.2.4 0.0.0.3|no auto-summary|exit|exit|write|exit
Distribution_R3|en|en|conf t|int lo0|no sh|exit|exit|write|exit
Distribution_R4|en|conf t|ipv6 unicast-routing|int se0/2/0|ipv6 add 2002:db8:acad:60::0/64|no sh|exit|exit|write|exit
OAI_EntryRouter|en|conf t|int se0/1/0|ipv6 add 2002:db8:acad:60::1/64|no sh|int se0/1/1|ipv6 add 2002:db8:acad:64::0/64|no sh|ipv6 address fe80::0 link-local|int se0/2/0|ipv6 add 2002:db8:acad:65::0/64|no sh|ipv6 address fe80::0 link-local|exit|exit|write|exit
OAI_DevR1|en|conf t|int se0/1/0|ipv6 add 2002:db8:acad:64::1/64|no sh|ipv6 address fe80::1 link-local|int gig0/0/0|ipv6 add 2002:db8:acad:66::0/64|no sh|ipv6 address fe80::0 link-local|exit|exit|write|exit
OAI_UPSR1|en|conf t|int se0/1/0|ipv6 add 2002:db8:acad:65::1/64|no sh|ipv6 address fe80::1 link-local|int gig0/0/0|ipv6 add 2002:db8:acad:67::0/64|no sh|ipv6 address fe80::0 link-local|exit|exit|write|exit
OAI_DevR1|en|conf t|ipv6 unicast-routing|ipv6 dhcp pool DevPool|dns-server 2002:db8:acad:66::254|domain-name nvidia.com|exit|int gig0/0/0|ipv6 dhcp server DevPool|ipv6 nd other-config-flag|exit|exit|write|exit
OAI_UPSR1|en|conf t|ipv6 unicast-routing|ipv6 dhcp pool UPSPool|address prefix 2002:db8:acad:67::/64|dns-server 2002:db8:acad:67::254|domain-name nvidia.com|exit|int gig0/0/0|ipv6 dhcp server UPSPool|ipv6 nd managed-config-flag|exit|exit|write|exit
OAI_DevR1|en|conf t|ipv6 route 2002:db8:acad:65::/64 2002:db8:acad:64::0|ipv6 route 2002:db8:acad:67::/64 2002:db8:acad:64::0|exit|write|exit
OAI_EntryRouter|en|conf t|ipv6 unicast-routing|ipv6 route 2002:db8:acad:66::/64 2002:db8:acad:64::1|ipv6 route 2002:db8:acad:67::/64 2002:db8:acad:65::1|exit|write|exit
OAI_UPSR1|en|conf t|ipv6 route 2002:db8:acad:66::/64 2002:db8:acad:65::0|ipv6 route 2002:db8:acad:64::/64 2002:db8:acad:65::0|exit|write|exit
OAI_UPSSw1|en|conf t|int range fa0/1 - 3|sw mo tr|channel-group 3 mode desirable|speed 100|duplex full|int range fa0/4 - 6|sw mo tr|channel-group 4 mode active|speed 100|duplex full|exit|exit|write|exit
OAI_UPSSw2|en|conf t|int range fa0/1 - 3|sw mo tr|channel-group 3 mode desirable|speed 100|duplex full|exit|exit|write|exit
OAI_UPSSw3|en|conf t|int range fa0/4 - 6|sw mo tr|channel-group 4 mode active|speed 100|duplex full|exit|exit|write|exit`,
  '2026 județeană': `
MainRouter_Art|en|conf t|hostname MainRouter_Art|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
MainRouter_Development|en|conf t|hostname MainRouter_Development|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
MainRouter_Testing|en|conf t|hostname MainRouter_Testing|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
MainRouter_Finance|en|conf t|hostname MainRouter_Finance|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
LinkRouter_1|en|conf t|hostname LinkRouter_1|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
LinkRouter_2|en|conf t|hostname LinkRouter_2|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
LinkRouter_3|en|conf t|hostname LinkRouter_3|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
LinkRouter_4|en|conf t|hostname LinkRouter_4|banner motd @###Accesul neautorizat pe acest router este strict interzis!###@|no ip domain-lookup|do wr|ex|ex
SwDev_1|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-6|sw mo tr|ex|do wr|ex|ex
SwDev_2|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-7|sw mo tr|ex|do wr|ex|ex
SwDev_3|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-10|sw mo tr|ex|do wr|ex|ex
SwDev_5|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-5|sw mo tr|ex|do wr|ex|ex
Sw_FL1_1|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-2|sw mo tr|ex|do wr|ex|ex
Sw_FL1_2|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-2|sw mo tr|ex|int fa0/3|sw mo acc|sw acc vlan 31|ex|do wr|ex|ex
Sw_FL2_2|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-2|sw mo tr|ex|int fa0/3|sw mo acc|sw acc vlan 32|ex|do wr|ex|ex
Sw_FL3_1|en|conf t|vlan 31|name Dev_Floor1|vlan 32|name Dev_Floor2|vlan 33|name Dev_Floor3|ex|int range fa0/1-2|sw mo tr|ex|int fa0/3|sw mo acc|sw acc vlan 33|ex|do wr|ex|ex
Router_Dev|en|conf t|int gig0/0.31|enc dot1q 31|ip add 201.85.32.1 255.255.254.0|int gig0/0.32|enc dot1q 32|ip add 201.85.36.1 255.255.255.192|int gig0/0.33|enc dot1q 33|ip add 201.85.36.97 255.255.255.240|int gig0/0|no sh|ex|do wr|ex|ex
MultilayerSwitch_Art|en|conf t|interface vlan 21|ip helper-address 193.87.71.2|interface vlan 22|ip helper-address 193.87.71.2|interface vlan 23|ip helper-address 193.87.71.3|interface vlan 24|ip helper-address 193.87.71.3|ex|do wr|ex|ex
SwDev_1|en|conf t|int range fa0/1-3|channel-group 1 mode desirable|do wr|ex|ex|ex
SwDev_2|en|conf t|int range fa0/1-3|channel-group 1 mode desirable|int range fa0/4-7|channel-group 2 mode desirable|do wr|ex|ex|ex
SwDev_3|en|conf t|int range fa0/1-4|channel-group 2 mode desirable|int range fa0/5-8|channel-group 3 mode active|do wr|ex|ex|ex
SwDev_4|en|conf t|int range fa0/1-4|channel-group 3 mode active|int range fa0/5-7|channel-group 4 mode active|do wr|ex|ex|ex
SwDev_5|en|conf t|int range fa0/1-3|channel-group 4 mode active|do wr|ex|ex|ex
LinkRouter_1|en|conf t|int gig0/0|standby 202 ip 101.202.101.5|standby 202 priority 110|standby preempt|standby 202 track gig0/1|standby 202 track gig0/2|int gig0/0|standby 202 preempt|do wr|ex|ex|ex
LinkRouter_2|en|conf t|int gig0/0|standby 202 ip 101.202.101.5|standby preempt|int gig0/0|standby 202 preempt|do wr|ex|ex|ex
LinkRouter_3|en|conf t|int gig0/0|standby 202 ip 101.202.101.5|standby 202 priority 120|standby preempt|standby 202 track gig0/1|standby 202 track gig0/2|int gig0/0|standby 202 preempt|do wr|ex|ex|ex
Router_Auto|en|conf t|ip access-list extended Block-Access-To-QA_Automation|15 deny tcp any 192.168.3.0 0.0.0.255 eq 22|25 permit icmp 192.168.1.0 0.0.0.255 192.168.3.0 0.0.0.255|35 permit icmp 192.168.2.0 0.0.0.255 192.168.3.0 0.0.0.255|45 permit icmp 192.168.4.0 0.0.0.255 192.168.3.0 0.0.0.255|80 deny ip any 192.168.3.0 0.0.0.255|int gig0/0|ip access-group Block-Access-To-QA_Automation out|do wr|ex|ex|ex
MainRouter_Development|en|conf t|router ospf 1337|router-id 20.20.20.1|int range gig0/0-1|ip ospf 1337 area 0|ip ospf hello-interval 5|ip ospf dead-interval 20|int gig0/2|ip ospf 1337 area 1|do wr|ex|ex|ex
MainRouter_Art|en|conf t|router ospf 1337|router-id 20.20.20.2|int range gig0/0-1|ip ospf hello-interval 5|ip ospf dead-interval 20|ip ospf 1337 area 0|int gig0/2|ip ospf 1337 area 2|do wr|ex|ex|ex
MainRouter_Finance|en|conf t|router ospf 1337|router-id 20.20.20.3|int range gig0/0-1|ip ospf 1337 area 0|ip ospf hello-interval 5|ip ospf dead-interval 20|do wr|ex|ex|ex
MainRouter_Testing|en|conf t|router ospf 1337|router-id 20.20.20.4|int range gig0/0-1|ip ospf 1337 area 0|ip ospf hello-interval 5|ip ospf dead-interval 20|int gig0/2|ip ospf 1337 area 4|do wr|ex|ex|ex
LinkRouter_1|en|conf t|router ospf 1337|router-id 10.10.10.10|int range gig0/0-2|ip ospf 1337 area 0|int range gig0/1-2|ip ospf hello-interval 5|ip ospf dead-interval 20|ip ospf priority 150|do wr|ex|ex|ex
LinkRouter_2|en|conf t|router ospf 1337|router-id 10.10.10.9|int range gig0/0-2|ip ospf 1337 area 0|int range gig0/1-2|ip ospf hello-interval 5|ip ospf dead-interval 20|do wr|ex|ex|ex
LinkRouter_3|en|conf t|router ospf 1337|router-id 10.10.10.8|int range gig0/0-2|ip ospf 1337 area 0|int range gig0/1-2|ip ospf hello-interval 5|ip ospf dead-interval 20|ip ospf priority 200|do wr|ex|ex|ex
LinkRouter_4|en|conf t|router ospf 1337|router-id 10.10.10.7|int range gig0/0-2|ip ospf 1337 area 0|int range gig0/1-2|ip ospf hello-interval 5|ip ospf dead-interval 20|do wr|ex|ex|ex
Router_Dev|en|conf t|router ospf 1337|router-id 30.30.30.1|int gig0/1|ip ospf 1337 area 1|int range gig0/0.31, gig0/0.32, gig0/0.33|ip ospf 1337 area 1|do wr|ex|ex|ex
Router_Art|en|conf t|router ospf 1337|router-id 30.30.30.2|int range gig0/0-1|ip ospf 1337 area 2|do wr|ex|ex|ex
Router_QA|en|conf t|router ospf 1337|router-id 30.30.30.4|int range gig0/0-1|ip ospf 1337 area 4|do wr|ex|ex|ex`,
  '2026 națională': `
R1|en|conf t|hostname R1|exit|wr|exit
R1|en|conf t|banner motd #Bine ati venit la Etapa Nationala AcadNet 2026!#|exit|wr|exit
SW1|en|conf t|int fa0/1|banner motd # Bine ati venit la Etapa Nationala AcadNet 2026!#|exit|wr|exit
SW1|en|conf t|enable secret Cisco123|line console 0|password cisco|login|exit|line vty 0 4|password cisco|login|exit|service password-encryption|exit|wr
R1|enable|conf t|line vty 0 4|transport input telnet|exit|exit|wr|exit
R1|en|conf t|router ospf 1|router-id 250.250.250.250|router eigrp 10|eigrp router-id 140.140.140.140
R1|en|conf t|router ospf 1|network 1.1.1.0 0.0.0.3 area 0|network 1.1.1.12 0.0.0.3 area 0|network 1.1.1.16 0.0.0.3 area 0
R5|en|conf t|router ospf 1|network 1.1.1.16 0.0.0.3 area 0|network 196.250.0.0 0.1.255.255 area 0
R1|en|conf t|router eigrp 10|network 1.1.1.0 0.0.0.3|network 1.1.1.12 0.0.0.3|network 1.1.1.24 0.0.0.3
R11|en|conf t|router eigrp 10|network 1.1.1.40 0.0.0.7|network 74.0.0.0 0.31.255.255
SEC_SW2|en|conf t|int range fa0/2-5|sw mo acc|sw acc vlan 20|switchport port-security||int fa0/2|switchport port-security maximum 2|switchport port-security mac-address 0030.A385.51D2||int fa0/3|switchport port-security maximum 2|switchport port-security mac-address 0001.4278.6CCE||int fa0/4|switchport port-security maximum 2|switchport port-security mac-address 0090.0C39.3ABA||int fa0/5|no switchport port-security||int range fa0/2-5|switchport port-security mac-address sticky
SEC_SW3|en|conf t|int range fa0/2-5|sw mo acc|sw acc vlan 30|switchport port-security|int fa0/2|switchport port-security violation restrict|switchport port-security mac-address 0001.C907.2145|int fa0/3|switchport port-security violation protect|switchport port-security mac-address 0010.11A6.A173
SEC_SW1|en|conf t|int range fa0/4-5|sw mo acc|sw acc vlan 10|switchport port-security|int fa0/2|sw mo acc|sw acc vlan 10|switchport port-security|switchport port-security mac-address 0001.97D8.1187|switchport port-security aging time 20|int fa0/4|switchport port-security mac-address 0060.3EE7.E578|switchport port-security aging time 60|switchport port-security violation restrict
SEC_SW1|en|conf t|int fa0/3|switchport port-security maximum 2|no switchport port-security violation shutdown|no switchport port-security mac-address 1234.5678.9ABC|no switchport port-security aging time 1440|switchport port-security mac-address 0002.1747.5149|switchport port-security mac-address 00D0.5861.DB94
Router0|en|conf t|ip access-list extended BLOCK_HTTP|remark Blocheaza HTTP pentru LAN_RaidTeam catre Server|deny tcp 192.168.10.0 0.0.0.255 host 100.100.100.2 eq 80|permit ip any any|ex|int gig0/1|ip access-group BLOCK_HTTP in
Router1|en|conf t|ip access-list extended BLOCK_PING|remark Blocheaza LAN_CosmeticShop catre LAN_CasualGaming|deny icmp 192.168.20.0 0.0.0.255 192.168.30.0 0.0.0.255 echo|permit ip any any|ex|int gig0/1|ip access-group BLOCK_PING in
Router2|en|conf t|ip access-list extended SERVER_RULES|remark Reguli multiple pentru server|permit tcp 192.168.21.0 0.0.0.255 host 100.100.100.2 eq 21|deny ip 192.168.21.0 0.0.0.255 host 100.100.100.2|permit tcp 192.168.31.0 0.0.0.255 host 100.100.100.2 eq 23|deny ip 192.168.20.0 0.0.0.255 host 100.100.100.2|permit icmp any host 100.100.100.2|ex|int gig0/0|ip access-group SERVER_RULES out
Router0|en|conf t|access-list 101 permit tcp 192.168.11.0 0.0.0.255 host 10.10.10.2 eq 23|int gig0/0|ip access-group 101 in
SW1|en|conf t|vlan 20|name doi|int range fa0/6-7|sw mo tr|int range fa0/1-4|no channel-group 1 mode desirable|int range fa0/2-4|channel-group 1 mode desirable
SW2|en|conf t|int fa0/9|sw acc vlan 20|int range fa0/1-3|no channel-group 3 mode active|channel-group 1 mode auto|int range fa0/4-6|no channel-group 1 mode passive|channel-group 3 mode active
RouterV|en|conf t|int gig0/1.10|encapsulation dot1q 30|int gig0/1.30|encapsulation dot1q 10|int Gig0/1.10|no encapsulation dot1q 30|int Gig0/1.30|no encapsulation dot1q 10|int Gig0/1.10|encapsulation dot1q 10|ip add 10.10.10.1 255.255.255.0|int Gig0/1.30|encapsulation dot1q 30|ip add 30.30.30.1 255.255.255.0
Router3|en|conf t|int gig0/2|no shut|int gig0/1.101|ip helper-address 170.170.170.2
Server_DHCP|en|conf t|ip route 0.0.0.0 0.0.0.0 170.170.170.1|int gig0/0|no sh|ip dhcp pool POOL-101|no default-router 112.112.112.1|default-router 100.100.100.1|ex|ip dhcp excluded-address 110.110.110.0|ip dhcp excluded-address 110.110.110.1|ip dhcp pool POOL-202|no network 110.110.110.0 255.255.253.0|network 110.110.110.0 255.255.255.0|ex|ip dhcp pool POOL-404|no network 172.16.3.128 255.255.255.128|network 130.130.130.0 255.255.255.0|no default-router 172.16.3.129|default-router 130.130.130.1
Iasi|en|conf t|router ospf 1|no network 200.200.200.0 0.0.0.255 area 1|network 200.200.200.0 0.0.0.255 area 0
Prahova|en|conf t|router ospf 2|ex|no router ospf 2|router ospf 1|router-id 2.2.2.2|network 50.50.50.0 0.0.0.255 area 0
Router0|en|conf t|ip route 210.210.210.0 255.255.255.0 141.141.141.2|no ip route 210.210.210.0 255.255.255.0 141.141.141.2|ip route 210.210.210.0 255.255.255.0 140.140.140.2`,
}

// Lines of the keys that a real device refuses too, with the reason.
const MISTAKES = {
  '2024 județeană': [
    'access-list 100 permit any any', // the protocol is missing
    'wr', // subject 6: one "exit" too many, so it is typed after the console was closed
  ],
  '2024 națională': ['ip ospf 100'], // incomplete
  '2025 județeană': ['exite'],
}

// What the .pka files already contained and the keys rely on.
const SETUP = {
  '2024 națională': { 'Small_Office-switch': ['interface range fa0/1-3', 'switchport mode access'] },
  '2025 națională': {
    'SO_Switch2-switch': ['interface range fa0/2-4', 'switchport mode access'],
    'GPU_Gateway-l3switch': ['interface gig1/0/1', 'no switchport'],
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`Core_SW${n}-l3switch`, ['interface range gig1/0/5, gig1/0/24', 'no switchport', ...[1, 2, 3, 4, 5, 6].flatMap((p) => [`interface port-channel ${p}`, 'no switchport'])]])),
  },
}

const kindOf = (body) => (/gig1\/[01]\//i.test(body) || /ip routing/.test(body) || /int vlan/.test(body) ? 'l3switch' : /sw(itchport)? |vtp |channel-group|snooping|\|vlan /.test(body) ? 'switch' : 'router')

function type(text, setup = {}) {
  const blocks = text.trim().split('\n').map((l) => {
    const [name, ...lines] = l.split('|')
    const body = lines.join('|')
    return { id: `${name}-${kindOf(body)}`, kind: kindOf(body), lines, body }
  })
  const devices = new Map()
  for (const b of blocks) {
    if (!devices.has(b.id)) devices.set(b.id, { id: b.id, kind: b.kind, startup: setup[b.id], interfaces: b.kind === 'router' ? [] : undefined })
    if (b.kind !== 'router') continue
    for (const m of b.body.matchAll(/(?:gig|se|fa|serial)[a-z]*\s?(\d+(?:\/\d+)+)(?:-(\d+))?/gi)) {
      const name = parseIfName(m[0].replace(/-\d+$/, ''))
      const base = name.replace(/\d+$/, '')
      const list = devices.get(b.id).interfaces
      for (let n = +name.slice(base.length); n <= +(m[2] ?? name.slice(base.length)); n++) if (!list.includes(base + n)) list.push(base + n)
    }
  }
  const net = createNetwork({ devices: [...devices.values()], links: [] })
  assert.deepEqual(net.errors, [])
  const refused = []
  for (const b of blocks) {
    net.exec(b.id, '!console-reset')
    for (const l of b.lines) {
      const r = net.exec(b.id, l)
      if (!r.ok) refused.push([b.id, l, r.output.trim().split('\n').pop()])
    }
  }
  return { net, refused }
}

for (const [paper, text] of Object.entries(KEYS)) {
  test(`baremul practic ${paper} este acceptat`, () => {
    const { net, refused } = type(text, SETUP[paper])
    assert.equal(net.lastError, null)
    assert.deepEqual([...new Set(refused.map(([, l]) => l))].sort(), [...(MISTAKES[paper] ?? [])].sort(), JSON.stringify(refused, null, 1))
  })
}
