// One-line descriptions for "?" help, keyed by keyword.
const RAW = `
aaa|Authentication, Authorization and Accounting
access|Set access mode characteristics of the interface
access-class|Filter connections based on an IP access list
access-group|Specify access control for packets
access-list|Add an access list entry
access-lists|List access lists
active|Enable LACP unconditionally
add|Add VLANs to the current list
address|Set the IP address of an interface
administratively-down|Administratively down
aging|Port-security aging commands
all|All VLANs / all entries
allowed|Set allowed VLAN characteristics when interface is in trunking mode
any|Any host
area|OSPF area parameters
arp|IP ARP table / ARP commands
authentication|Authentication subcommands
auto|Automatic negotiation
auto-summary|Enable automatic network number summarization
aux|Auxiliary line
bandwidth|Set bandwidth informational parameter
banner|Define a login banner
bpduguard|Don't accept BPDUs on this interface
brief|Brief summary
cdp|CDP information / global CDP configuration
channel-group|Etherchannel/port bundling configuration
clear|Reset functions
clock|Manage the system clock / configure interface clock
config|Running configuration
configure|Enter configuration mode
connected|Connected
console|Primary terminal line
copy|Copy from one file to another
cost|Interface cost
crypto|Encryption module
databits|Set number of data bits per character
dead-interval|Interval after which a neighbor is declared dead
default-gateway|Specify default gateway (if not routing IP)
default-information|Control distribution of default information
default-router|Default routers
delay|Specify interface throughput delay
delete|Delete a file
deny|Specify packets to reject
description|Interface specific description
desirable|Enable PAgP unconditionally
destination|Destination of tunnel
detail|Detailed information
dhcp|Configure DHCP
disable|Turn off privileged commands
dns-server|DNS servers
do|To run exec commands in config mode
domain|Set the name of the VTP administrative domain
domain-lookup|Enable IP Domain Name System hostname translation
domain-name|Define the default domain name
dot1q|IEEE 802.1Q Virtual LAN
duplex|Configure duplex operation
dynamic|Set trunking mode to dynamically negotiate
echo|Echo (ping)
eigrp|Enhanced Interior Gateway Routing Protocol (EIGRP)
enable|Turn on privileged commands / modify enable password parameters
encapsulation|Set encapsulation type for an interface
end|Exit from configure mode
eq|Match only packets on a given port number
erase|Erase a filesystem
established|Match established connections
etherchannel|EtherChannel information
except|All VLANs except the following
excluded-address|Prevent DHCP from assigning certain addresses
exec-timeout|Set the EXEC timeout
exit|Exit from the current mode
extended|Extended Access List
gateway|Gateway
generate|Generate new keys
gre|Generic Route Encapsulation
hello-interval|Time between HELLO packets
helper-address|Specify a destination address for UDP broadcasts
history|Display the session command history
host|A single host address
hostname|Set system's network name
icmp|Internet Control Message Protocol
in|Inbound packets
inside|Inside address translation
interface|Select an interface to configure
interfaces|Interface status and configuration
ip|Global IP configuration / IP information
ipv6|IPv6 information / configuration
isakmp|ISAKMP configuration
key|Key management
line|Configure a terminal line
link-local|Use link-local address
lldp|LLDP information / configuration
local|Local password checking
logging|Modify message logging facilities
login|Enable password checking
logout|Exit from the EXEC
mac|MAC configuration
mac-address|Secure MAC address / MAC address
maximum|Max secure addresses
message-digest|Message Digest authentication
mode|Set trunking mode / VTP mode / tunnel mode of the interface
motd|Set Message of the Day banner
name|Ascii name of the VLAN
nat|NAT interface commands / NAT configuration
native|Set trunking native characteristics when interface is in trunking mode
neighbors|Neighbor entries
network|Enable routing on an IP network / network number and mask
no|Negate a command or set its defaults
nonegotiate|Device will not engage in negotiation protocol on this interface
none|None
ntp|Configure NTP
on|Enable Etherchannel only
ospf|Open Shortest Path First (OSPF)
out|Outbound packets
outside|Outside address translation
overload|Overload an address translation
passive|Enable LACP only if a LACP device is detected
passive-interface|Suppress routing updates on an interface
password|Set the password
permit|Specify packets to forward
ping|Send echo messages
pool|Define a pool of addresses
port|Source port
port-channel|Port-channel interface
port-security|Security related command
portfast|Spanning tree portfast options
ppp|Point-to-Point Protocol
preempt|Overthrow lower priority Active routers
priority|Set the priority
privilege|Set user privilege level
protect|Security violation protect mode
protocols|IP routing protocol process parameters and statistics
range|Interface range command
redistribute|Redistribute information from another routing protocol
reload|Halt and perform a cold restart
remark|Access list entry comment
remove|Remove VLANs from the current list
restrict|Security violation restrict mode
rip|Routing Information Protocol (RIP)
root|Configure switch as root
route|IP routing table / establish static routes
router|Enable a routing process
router-id|Router-id for this process
routing|Enable IP routing
rsa|Generate RSA keys
running-config|Current operating configuration
secondary|Make this IP address a secondary address / backup root
secret|Assign the privileged level secret / specify the secret for the user
service|Modify use of network based services
show|Show running system information
shutdown|Shutdown the selected interface / security violation shutdown mode
snooping|DHCP Snooping
source|Source of packets / source address translation
spanning-tree|Spanning Tree Subsystem
speed|Configure speed operation
ssh|Open a secure shell client connection / Secure Shell
standard|Standard Access List
standby|HSRP interface configuration commands
startup-config|Contents of startup configuration
static|Static entry
sticky|Configure dynamic secure addresses as sticky
subnets|Consider subnets for redistribution into OSPF
switchport|Set switching mode characteristics
tcp|Transmission Control Protocol
telnet|Open a telnet connection / TCP Telnet protocol
terminal|Configure from the terminal / set terminal line parameters
traceroute|Trace route to destination
transport|Define transport protocols for line
trunk|Set trunking characteristics of the interface
trust|DHCP Snooping trust config
tunnel|Protocol-over-protocol tunneling
udp|User Datagram Protocol
unicast-routing|Enable unicast routing
username|Establish User Name Authentication
version|Version
violation|Security violation mode
vlan|VLAN commands
voice|Voice appliance attributes
vtp|Configure global VTP state
vty|Virtual terminal
write|Write running configuration to memory`
export const HELP = Object.fromEntries(RAW.trim().split('\n').map((l) => l.split('|')))
